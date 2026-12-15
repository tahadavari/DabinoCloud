using System.Security.Claims;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Identity;
using Npgsql;

namespace Billing.Api;

internal sealed record StaffUser(string Username, string PasswordHash, string Role);
internal sealed record LoginRequest(string Username, string Password);

internal static class Staff
{
    public const string Owner = "Owner";
    public const string Support = "Support";
    public const string Viewer = "Viewer";
    public const string Manage = "Manage";

    public static void Map(RouteGroupBuilder api)
    {
        api.MapGet("/auth/csrf", (HttpContext context, IAntiforgery antiforgery) =>
        {
            context.Response.Headers.CacheControl = "no-store";
            return new { token = antiforgery.GetAndStoreTokens(context).RequestToken };
        }).AllowAnonymous();
        api.MapGet("/auth/me", (HttpContext context) => new
        {
            username = context.User.Identity!.Name,
            role = context.User.FindFirstValue(ClaimTypes.Role)
        });
        api.MapGet("/auth/config", (IConfiguration configuration) =>
            new
            {
                demo = configuration.GetValue<bool>("Demo:Enabled"),
                demoUrl = configuration["PublicDemo:Url"]
            }).AllowAnonymous();
        api.MapPost("/auth/login", Login).AllowAnonymous().RequireRateLimiting("login");
        api.MapPost("/auth/logout", async (HttpContext context) =>
        {
            await context.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            return Results.NoContent();
        });
    }

    public static async Task Seed(NpgsqlDataSource source, IConfiguration configuration, CancellationToken ct)
    {
        var demo = configuration.GetValue<bool>("Demo:Enabled");
        var hasher = new PasswordHasher<string>();
        await using var db = await source.OpenConnectionAsync(ct);
        foreach (var role in new[] { Owner, Support, Viewer })
        {
            var username = configuration[$"Accounts:{role}:Username"] ?? role.ToLowerInvariant();
            var configuredPassword = configuration[$"Accounts:{role}:Password"];
            var password = string.IsNullOrEmpty(configuredPassword) ? (demo ? $"Local-{role}-Desk-2026!" : null) : configuredPassword;
            if (password is null) continue;
            if (password.Length < 14 || username.Length is < 1 or > 80)
                throw new InvalidOperationException($"Invalid configured {role} account.");
            username = username.ToLowerInvariant();
            // Existing passwords remain stable across restarts. Set a fresh username to add a reviewer.
            await db.Write("""
                INSERT INTO staff_users (username, password_hash, role) VALUES (@username, @hash, @role)
                ON CONFLICT (username) DO NOTHING
                """, new { username, hash = hasher.HashPassword(username, password), role }, ct);
        }
        if (await db.One<int>("SELECT count(*)::int FROM staff_users WHERE role = 'Owner'", null, ct) == 0)
            throw new InvalidOperationException("Configure an owner password before starting the billing desk.");
    }

    private static async Task<IResult> Login(LoginRequest input, NpgsqlDataSource source, HttpContext context,
        CancellationToken ct)
    {
        if (input.Username is null || input.Password is null || input.Username.Length is < 1 or > 80
            || input.Password.Length is < 1 or > 256)
            throw RequestProblem.Bad("Supply a username and password.");
        await using var db = await source.OpenConnectionAsync(ct);
        var user = await db.One<StaffUser>("""
            SELECT username, password_hash AS "PasswordHash", role FROM staff_users WHERE username = @username
            """, new { username = input.Username.Trim().ToLowerInvariant() }, ct);
        if (user is null || new PasswordHasher<string>().VerifyHashedPassword(user.Username, user.PasswordHash,
                input.Password) == PasswordVerificationResult.Failed)
            throw new RequestProblem(401, "Invalid credentials.");

        var identity = new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, user.Username),
            new Claim(ClaimTypes.Name, user.Username), new Claim(ClaimTypes.Role, user.Role)],
            CookieAuthenticationDefaults.AuthenticationScheme);
        await context.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme, new ClaimsPrincipal(identity));
        return Results.Ok(new { user.Username, user.Role });
    }
}
