using System.Net;
using System.Text.Json;
using Npgsql;

namespace Billing.Api;

internal sealed record ProviderWork(Guid Id, Guid ServerId, string Action, string Name, int Attempts);
internal sealed record ProviderServer(Guid Id, string State, DateTime? RunningAt, DateTime? StoppedAt);
internal sealed record ProviderOperation(Guid Id, DateTime? AppliedAt, ProviderServer? Server);
internal sealed record ProviderRequest(Guid ResourceId, string Action, string? Name);

internal sealed class Reconciler(NpgsqlDataSource source, IHttpClientFactory clients, ILogger<Reconciler> logger)
{
    internal static readonly JsonSerializerOptions ProviderJson = new(JsonSerializerDefaults.Web)
    {
        PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower
    };

    public async Task<int> Run(CancellationToken ct)
    {
        using var client = clients.CreateClient("provider");
        var processed = 0;
        for (var index = 0; index < 16; index++)
        {
            var work = await Claim(ct);
            if (work is null) break;
            try
            {
                var operation = await Observe(client, work, ct);
                await Record(work, operation, ct);
                processed++;
            }
            catch (Exception error) when (!ct.IsCancellationRequested && error is HttpRequestException or OperationCanceledException or JsonException)
            {
                logger.LogWarning("Provider result uncertain for operation {OperationId}, server {ServerId}, attempt {Attempt}",
                    work.Id, work.ServerId, work.Attempts);
                await Retry(work, error is HttpRequestException { StatusCode: { } status }
                    ? $"Provider returned {(int)status}." : "Provider response unavailable.", ct);
            }
        }
        return processed;
    }

    private async Task<ProviderWork?> Claim(CancellationToken ct)
    {
        await using var db = await source.OpenConnectionAsync(ct);
        return await db.One<ProviderWork>("""
            WITH next AS (
                SELECT o.id, s.name FROM infrastructure_operations o JOIN servers s ON s.id = o.server_id
                WHERE o.status <> 'done' AND o.available_at <= clock_timestamp()
                    AND (o.action = 'create' OR EXISTS (SELECT 1 FROM infrastructure_operations c
                        WHERE c.server_id = s.id AND c.action = 'create' AND c.status = 'done'))
                ORDER BY o.available_at, o.id FOR UPDATE OF o SKIP LOCKED LIMIT 1
            ) UPDATE infrastructure_operations o SET attempts = attempts + 1,
                available_at = clock_timestamp() + interval '15 seconds' FROM next WHERE o.id = next.id
            RETURNING o.id, o.server_id AS "ServerId", o.action, next.name, o.attempts
            """, null, ct);
    }

    private static async Task<ProviderOperation> Observe(HttpClient client, ProviderWork work, CancellationToken ct)
    {
        var path = $"/operations/{work.Id}";
        using var lookup = await client.GetAsync(path, ct);
        if (lookup.StatusCode != HttpStatusCode.NotFound)
        {
            lookup.EnsureSuccessStatusCode();
            var known = await lookup.Content.ReadFromJsonAsync<ProviderOperation>(ProviderJson, ct);
            if (known?.AppliedAt is not null) return known;
        }
        var payload = new ProviderRequest(work.ServerId, work.Action, work.Action == "create" ? work.Name : null);
        using var response = await client.PutAsJsonAsync(path, payload, ProviderJson, ct);
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<ProviderOperation>(ProviderJson, ct)
            ?? throw new JsonException("Missing operation.");
    }

    private async Task Retry(ProviderWork work, string detail, CancellationToken ct)
    {
        await using var db = await source.OpenConnectionAsync(ct);
        await db.Write("""
            UPDATE infrastructure_operations SET status = 'uncertain', last_error = @detail,
                available_at = clock_timestamp() + make_interval(secs => @delay)
            WHERE id = @id AND attempts = @attempts AND status <> 'done'
            """, new { work.Id, work.Attempts, detail, delay = Math.Min(work.Attempts, 10) }, ct);
    }

    private async Task Record(ProviderWork work, ProviderOperation operation, CancellationToken ct)
    {
        if (operation.Id != work.Id || operation.AppliedAt is null || operation.Server?.Id != work.ServerId)
            throw new JsonException("Invalid provider operation result.");
        var observed = operation.Server;
        await using var db = await source.OpenConnectionAsync(ct);
        await using var tx = await db.BeginTransactionAsync(ct);
        await Ips.LockInventory(db, tx, ct);
        var current = await db.One<int>("SELECT attempts FROM infrastructure_operations WHERE id = @id FOR UPDATE",
            new { work.Id }, ct, tx);
        if (current != work.Attempts) return;
        var done = work.Action == "create" ? observed.State == "running" : observed.State == "deleted";
        if (work.Action == "create")
        {
            await db.Write("""
                UPDATE servers SET state = CASE WHEN desired_state = 'terminated' THEN 'terminating'
                        WHEN @runningAt::timestamptz IS NOT NULL THEN 'running' ELSE 'provisioning' END,
                    running_at = coalesce(running_at, @runningAt) WHERE id = @serverId
                """, new { work.ServerId, observed.RunningAt }, ct, tx);
        }
        else if (done && observed.StoppedAt is DateTime stop)
        {
            await db.Write("""
                UPDATE servers SET state = 'terminated', running_at = coalesce(running_at, @runningAt),
                    stopped_at = @stop WHERE id = @serverId
                """, new { work.ServerId, observed.RunningAt, stop }, ct, tx);
            await Ips.ReleaseAll(db, tx, work.ServerId, stop, ct);
        }
        else if (done)
        {
            throw new JsonException("Deleted provider server has no stop time.");
        }
        await db.Write("""
            UPDATE infrastructure_operations SET status = @status, last_error = NULL,
                available_at = clock_timestamp() + interval '1 second' WHERE id = @id
            """, new { work.Id, status = done ? "done" : "pending" }, ct, tx);
        await tx.CommitAsync(ct);
        logger.LogInformation("Reconciled operation {OperationId}, server {ServerId}, provider state {State}",
            work.Id, work.ServerId, observed.State);
    }
}
