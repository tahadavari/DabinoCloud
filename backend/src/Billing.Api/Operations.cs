using System.Text.Json;
using Npgsql;

namespace Billing.Api;

internal sealed record AdvanceInput(int Minutes);
internal sealed record FaultInput(double BeforeRate, double AfterRate, double LatencySeconds, string? NextFailure);

internal static class Operations
{
    public static void Map(RouteGroupBuilder api)
    {
        api.MapGet("/overview", Overview);
        var ops = api.MapGroup("/ops").RequireAuthorization(Staff.Owner);
        ops.MapGet("/", Status);
        ops.MapPost("/clock", async (AdvanceInput input, BusinessClock clock, CancellationToken ct) =>
            Results.Ok(new { utcNow = await clock.Advance(input.Minutes, ct) }));
        ops.MapPost("/billing", async (BillingEngine engine, CancellationToken ct) =>
            Results.Ok(new { posted = await engine.Run(ct) }));
        ops.MapPost("/reconcile", async (Reconciler service, CancellationToken ct) =>
            Results.Ok(new { processed = await service.Run(ct) }));
        ops.MapPut("/faults", SetFaults);
    }

    private static async Task<IResult> Overview(HttpRequest request, NpgsqlDataSource source, CancellationToken ct)
    {
        Inputs.CheckQuery(request.Query);
        await using var db = await source.OpenConnectionAsync(ct);
        var counts = await db.One<dynamic>("""
            SELECT (SELECT count(*) FROM customers) AS customers,
            (SELECT count(*) FROM servers WHERE state = 'running') AS running,
            (SELECT count(*) FROM servers WHERE state = 'terminated') AS terminated,
            (SELECT count(*) FROM ip_assignments WHERE ends_at IS NULL) AS allocated,
            ((SELECT count(*) FROM ip_addresses) - (SELECT count(*) FROM ip_assignments WHERE ends_at IS NULL)) AS available,
            (SELECT count(*) FROM infrastructure_operations WHERE status <> 'done') AS pending,
            (SELECT count(*) FROM infrastructure_operations WHERE status = 'uncertain') AS uncertain
            """, null, ct);
        var activity = await db.Many<dynamic>("""
            SELECT e.id, c.name AS "customerName", e.kind, e.amount::text AS amount, e.occurred_at AS "occurredAt"
            FROM ledger_entries e JOIN customers c ON c.id = e.customer_id ORDER BY e.occurred_at DESC, e.id LIMIT 12
            """, null, ct);
        return Results.Ok(new { counts, activity });
    }

    private static async Task<IResult> Status(HttpRequest request, BusinessClock clock, NpgsqlDataSource source,
        CancellationToken ct)
    {
        Inputs.CheckQuery(request.Query);
        await using var db = await source.OpenConnectionAsync(ct);
        var operations = await db.Many<dynamic>("""
            SELECT id, server_id AS "serverId", status, action, attempts, last_error AS "lastError"
            FROM infrastructure_operations WHERE status <> 'done' ORDER BY available_at LIMIT 100
            """, null, ct);
        var failures = await db.Many<dynamic>("""
            SELECT resource_kind AS "resourceKind", resource_id AS "resourceId", available_at AS "retryAt", reason
            FROM billing_failures ORDER BY available_at LIMIT 100
            """, null, ct);
        return Results.Ok(new { utcNow = await clock.UtcNow(ct), clock.IsSimulated, clock.ControlsEnabled,
            operations, failures });
    }

    private static async Task<IResult> SetFaults(FaultInput input, BusinessClock clock, IHttpClientFactory clients,
        CancellationToken ct)
    {
        if (!clock.ControlsEnabled) throw RequestProblem.Missing("Fault controls are disabled.");
        if (input.BeforeRate is < 0 or > 1 || input.AfterRate is < 0 or > 1 || input.LatencySeconds is < 0 or > 30
            || input.NextFailure is not (null or "before" or "after")) throw RequestProblem.Bad("Invalid fault settings.");
        using var client = clients.CreateClient("provider");
        using var response = await client.PutAsJsonAsync("/faults", input, Reconciler.ProviderJson, ct);
        if (!response.IsSuccessStatusCode) throw new RequestProblem(502, "Provider rejected the fault settings.");
        return Results.Ok(await response.Content.ReadFromJsonAsync<JsonElement>(ct));
    }
}

internal sealed class Jobs(BillingEngine billing, Reconciler reconciler, IConfiguration configuration,
    ILogger<Jobs> logger) : BackgroundService
{
    protected override Task ExecuteAsync(CancellationToken stoppingToken) =>
        !configuration.GetValue("Workers:Enabled", true) ? Task.CompletedTask : Task.WhenAll(
            Repeat("reconciliation", TimeSpan.FromSeconds(1), reconciler.Run, stoppingToken),
            Repeat("billing", TimeSpan.FromSeconds(20), billing.Run, stoppingToken));

    private async Task Repeat(string job, TimeSpan interval, Func<CancellationToken, Task<int>> run, CancellationToken ct)
    {
        using var timer = new PeriodicTimer(interval);
        while (await timer.WaitForNextTickAsync(ct))
        {
            try { await run(ct); }
            catch (Exception error) when (!ct.IsCancellationRequested)
            {
                logger.LogError(error, "Background {Job} run failed and will retry", job);
            }
        }
    }
}
