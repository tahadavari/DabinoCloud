using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using Billing.Api;
using Billing.Api.Migrations;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.EntityFrameworkCore;
using Npgsql;

var builder = WebApplication.CreateBuilder(args);
builder.Logging.ClearProviders().AddJsonConsole(options => options.IncludeScopes = true);
builder.Logging.AddFilter("Microsoft.AspNetCore.Hosting.Diagnostics", LogLevel.Warning);
builder.Logging.AddFilter("Microsoft.EntityFrameworkCore", LogLevel.Warning);
var configuration = builder.Configuration;
var connectionString = configuration.GetConnectionString("Billing")
    ?? throw new InvalidOperationException("ConnectionStrings:Billing must be configured.");
var internalToken = configuration["Infrastructure:Token"];
if (string.IsNullOrEmpty(internalToken)) throw new InvalidOperationException("Infrastructure:Token must be configured.");

builder.Services.AddSingleton(_ => NpgsqlDataSource.Create(connectionString));
builder.Services.AddDbContext<BillingDbContext>(options => options.UseNpgsql(connectionString));
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton<BusinessClock>();
builder.Services.AddSingleton<IBusinessClock>(services => services.GetRequiredService<BusinessClock>());
builder.Services.AddSingleton<BillingEngine>();
builder.Services.AddSingleton<Reconciler>();
builder.Services.AddHostedService<Jobs>();
builder.Services.AddHttpClient("provider", client =>
{
    client.BaseAddress = new Uri(configuration["Infrastructure:BaseUrl"] ?? "http://localhost:8000");
    client.Timeout = TimeSpan.FromSeconds(5);
    client.DefaultRequestHeaders.Add("X-Internal-Token", internalToken);
});
builder.Services.ConfigureHttpJsonOptions(options =>
    options.SerializerOptions.UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow);
builder.Services.AddProblemDetails();
builder.Services.AddOpenApi();
builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
    if (configuration["ReverseProxy:Address"] is not { } proxyAddress) return;
    options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    options.KnownIPNetworks.Clear();
    options.KnownProxies.Clear();
    options.KnownProxies.Add(IPAddress.Parse(proxyAddress));
    options.RequireHeaderSymmetry = true;
});
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = 429;
    options.AddPolicy("login", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown", _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = 30,
            Window = TimeSpan.FromMinutes(1),
            QueueLimit = 0
        }));
});

var demo = configuration.GetValue<bool>("Demo:Enabled");
var secureCookies = configuration.GetValue("Authentication:SecureCookies", true);
var securePolicy = secureCookies ? CookieSecurePolicy.Always : CookieSecurePolicy.SameAsRequest;
var protection = builder.Services.AddDataProtection().SetApplicationName("MiniCloudBillingDesk");
if (configuration["Authentication:KeyDirectory"] is { } keyDirectory)
    protection.PersistKeysToFileSystem(new DirectoryInfo(keyDirectory));
builder.Services.AddAntiforgery(options =>
{
    options.HeaderName = "X-CSRF-Token";
    options.Cookie.Name = "billing-csrf";
    options.Cookie.SecurePolicy = securePolicy;
    options.Cookie.SameSite = SameSiteMode.Strict;
});
builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme).AddCookie(options =>
{
    options.Cookie.Name = "billing-session";
    options.Cookie.HttpOnly = true;
    options.Cookie.SameSite = SameSiteMode.Strict;
    options.Cookie.SecurePolicy = securePolicy;
    options.ExpireTimeSpan = TimeSpan.FromHours(8);
    options.Events.OnRedirectToLogin = context => { context.Response.StatusCode = 401; return Task.CompletedTask; };
    options.Events.OnRedirectToAccessDenied = context => { context.Response.StatusCode = 403; return Task.CompletedTask; };
});
builder.Services.AddAuthorization(options =>
{
    options.AddPolicy(Staff.Owner, policy => policy.RequireRole(Staff.Owner));
    options.AddPolicy(Staff.Manage, policy => policy.RequireRole(Staff.Owner, Staff.Support));
});

var app = builder.Build();
app.UseForwardedHeaders();
app.UseExceptionHandler(new ExceptionHandlerOptions
{
    SuppressDiagnosticsCallback = context => context.Exception is RequestProblem or AntiforgeryValidationException
        or BadHttpRequestException or OverflowException or PostgresException { SqlState: "23505" or "23P01" },
    ExceptionHandler = async context =>
    {
        var exception = context.Features.Get<IExceptionHandlerFeature>()?.Error;
        var (status, detail) = exception switch
        {
            RequestProblem problem => (problem.Status, problem.Message),
            AntiforgeryValidationException => (400, "Missing or invalid CSRF token."),
            BadHttpRequestException => (400, "Malformed input."),
            OverflowException => (400, "Numeric value out of range."),
            PostgresException { SqlState: "23505" or "23P01" } => (409, "The request conflicts with existing data."),
            _ => (500, "An unexpected error occurred.")
        };
        await Results.Problem(statusCode: status, detail: detail, extensions: new Dictionary<string, object?>
        {
            ["traceId"] = context.TraceIdentifier
        }).ExecuteAsync(context);
    }
});
app.UseStatusCodePages(async context => await Results.Problem(statusCode: context.HttpContext.Response.StatusCode)
    .ExecuteAsync(context.HttpContext));
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();
app.Use(async (context, next) =>
{
    context.Response.Headers["X-Request-ID"] = context.TraceIdentifier;
    if (context.Request.Path.StartsWithSegments("/api") && !HttpMethods.IsGet(context.Request.Method)
        && !HttpMethods.IsHead(context.Request.Method) && !HttpMethods.IsOptions(context.Request.Method))
    {
        var antiforgery = context.RequestServices.GetRequiredService<IAntiforgery>();
        await antiforgery.ValidateRequestAsync(context);
    }
    await next(context);
});

app.MapGet("/health", () => Results.Ok(new { status = "alive" }));
app.MapGet("/ready", async (NpgsqlDataSource source, CancellationToken ct) =>
{
    await using var db = await source.OpenConnectionAsync(ct);
    await db.Write("SELECT 1", null, ct);
    return Results.Ok(new { status = "ready" });
});
app.MapGet("/internal/clock", async (HttpContext context, IBusinessClock clock, CancellationToken ct) =>
{
    var supplied = context.Request.Headers["X-Internal-Token"].ToString();
    if (!CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(supplied), Encoding.UTF8.GetBytes(internalToken)))
        return Results.Unauthorized();
    return Results.Ok(await clock.UtcNow(ct));
});
if (demo) app.MapOpenApi("/api/openapi/{documentName}.json").RequireAuthorization();
var api = app.MapGroup("/api").RequireAuthorization();
Staff.Map(api);
Customers.Map(api);
BillingReplay.Map(api);
Servers.Map(api);
Ips.Map(api);
Operations.Map(api);

await using (var scope = app.Services.CreateAsyncScope())
{
    var services = scope.ServiceProvider;
    await services.GetRequiredService<BillingDbContext>().Database.MigrateAsync();
    await services.GetRequiredService<BusinessClock>().Initialize(CancellationToken.None);
    await Staff.Seed(services.GetRequiredService<NpgsqlDataSource>(), configuration, CancellationToken.None);
}

await app.RunAsync();

public partial class Program;
