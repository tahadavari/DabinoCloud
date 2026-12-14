using Npgsql;

namespace Billing.Api;

internal sealed record BillableUsage(DateTime StartsAt, Guid CustomerId, Guid? AssignmentId);
internal sealed record PostedHour(Guid CustomerId, long Price, Guid? AssignmentId);
internal enum BillingCheckpoint { BeforeCommit, AfterCommit }

internal sealed class BillingEngine(NpgsqlDataSource source, IBusinessClock clock, IConfiguration config,
    ILogger<BillingEngine> logger)
{
    private readonly long serverPrice = PositivePrice(config.GetValue("Billing:ServerPrice", 40L));
    private readonly long ipPrice = PositivePrice(config.GetValue("Billing:IpPrice", 12L));

    private static long PositivePrice(long value) => value > 0 ? value
        : throw new InvalidOperationException("Billing prices must be positive minor units.");

    public async Task<int> Run(CancellationToken ct)
    {
        var runId = Guid.NewGuid();
        using var scope = logger.BeginScope(new Dictionary<string, object> { ["BillingRunId"] = runId });
        var cutoff = await clock.UtcNow(ct);
        var total = 0;
        foreach (var kind in new[] { "server", "ip" })
        {
            var table = kind == "server" ? "servers" : "ip_addresses";
            await using var db = await source.OpenConnectionAsync(ct);
            Guid cursor = Guid.Empty;
            while (true)
            {
                var page = (await db.Many<Guid>($"""
                    SELECT id FROM {table} WHERE id > @cursor AND NOT EXISTS (
                        SELECT 1 FROM billing_failures WHERE resource_kind = @kind
                            AND resource_id = id AND available_at > clock_timestamp()
                    ) ORDER BY id LIMIT 128
                    """, new { cursor, kind }, ct)).ToList();
                foreach (var id in page)
                {
                    try { total += await Process(kind, id, cutoff, ct); }
                    catch (Exception error) when (!ct.IsCancellationRequested)
                    {
                        logger.LogError(error, "Billing item failed for {ResourceKind} {ResourceId}", kind, id);
                        await db.Write("""
                            INSERT INTO billing_failures (resource_kind, resource_id, available_at, reason)
                            VALUES (@kind, @id, clock_timestamp() + interval '10 seconds', @reason)
                            ON CONFLICT (resource_kind, resource_id) DO UPDATE
                            SET available_at = excluded.available_at, reason = excluded.reason
                            """, new { kind, id, reason = error.GetType().Name }, ct);
                    }
                }
                if (page.Count < 128) break;
                cursor = page[^1];
            }
        }
        logger.LogInformation("Billing run {BillingRunId} posted {ChargeCount} charges through {Cutoff}", runId, total, cutoff);
        return total;
    }

    internal async Task<int> Process(string kind, Guid id, DateTime cutoff, CancellationToken ct,
        Action<BillingCheckpoint, int>? checkpoint = null, int maxHours = 16)
    {
        var count = 0;
        var table = kind == "server" ? "servers" : "ip_addresses";
        var price = kind == "server" ? serverPrice : ipPrice;
        for (; count < maxHours; count++)
        {
            await using var db = await source.OpenConnectionAsync(ct);
            await using var tx = await db.BeginTransactionAsync(ct);
            await Ips.LockInventory(db, tx, ct, shared: true);
            if (await db.One<Guid>($"SELECT id FROM {table} WHERE id = @id FOR UPDATE", new { id }, ct, tx) == Guid.Empty)
                return count;
            if (await Deferred(kind, id, db, tx, ct)) return count;
            var end = await db.One<DateTime?>("""
                SELECT max(hour_end) FROM billing_hours WHERE resource_kind = @kind AND resource_id = @id
                """, new { kind, id }, ct, tx);
            var lower = end ?? DateTime.UnixEpoch;
            var usage = await NextUsage(kind, id, lower, cutoff, db, tx, ct);
            if (usage is null)
            {
                await db.Write("DELETE FROM billing_failures WHERE resource_kind = @kind AND resource_id = @id",
                    new { kind, id }, ct, tx);
                await tx.CommitAsync(ct);
                return count;
            }
            var posted = await Post(kind, id, usage, price, db, tx, ct);
            checkpoint?.Invoke(BillingCheckpoint.BeforeCommit, count);
            await tx.CommitAsync(ct);
            checkpoint?.Invoke(BillingCheckpoint.AfterCommit, count);
            logger.LogInformation("{Action} {ResourceKind} {ResourceId} hour {HourStart} customer {CustomerId}",
                posted ? "Posted" : "Reused", kind, id, usage.StartsAt, usage.CustomerId);
        }
        return count;
    }

    private static Task<bool> Deferred(string kind, Guid id, NpgsqlConnection db, NpgsqlTransaction tx,
        CancellationToken ct) => db.One<bool>(kind == "server" ? """
        SELECT EXISTS (SELECT 1 FROM servers WHERE id = @id AND state = 'terminating')
        """ : """
        SELECT EXISTS (SELECT 1 FROM ip_assignments a JOIN servers s ON s.id = a.server_id
            WHERE a.ip_id = @id AND a.ends_at IS NULL AND s.state = 'terminating')
        """, new { id }, ct, tx);

    private static Task<BillableUsage?> NextUsage(string kind, Guid id, DateTime lower, DateTime cutoff,
        NpgsqlConnection db, NpgsqlTransaction tx, CancellationToken ct) => db.One<BillableUsage>(kind == "server" ? """
        SELECT greatest(running_at, @lower) AS "StartsAt", customer_id AS "CustomerId", NULL::uuid AS "AssignmentId"
        FROM servers WHERE id = @id AND running_at IS NOT NULL
            AND greatest(running_at, @lower) < least(stopped_at, @cutoff)
        """ : """
        SELECT greatest(a.starts_at, s.running_at, @lower) AS "StartsAt", a.customer_id AS "CustomerId",
            a.id AS "AssignmentId" FROM ip_assignments a JOIN servers s ON s.id = a.server_id
        WHERE a.ip_id = @id AND s.running_at IS NOT NULL
            AND greatest(a.starts_at, s.running_at, @lower) < least(a.ends_at, s.stopped_at, @cutoff)
        ORDER BY "StartsAt", a.version LIMIT 1
        """, new { id, lower, cutoff }, ct, tx);

    private static async Task<bool> Post(string kind, Guid id, BillableUsage usage, long price, NpgsqlConnection db,
        NpgsqlTransaction tx, CancellationToken ct)
    {
        var parameters = new { kind, id, usage.StartsAt, usage.CustomerId, usage.AssignmentId, price,
            ledgerId = Guid.NewGuid(), ledgerKind = $"{kind}_charge" };
        var existing = await db.One<PostedHour>("""
            SELECT customer_id AS "CustomerId", price, source_assignment_id AS "AssignmentId" FROM billing_hours
            WHERE resource_kind = @kind AND resource_id = @id AND hour_start = @startsAt
            """, parameters, ct, tx);
        if (existing is not null)
        {
            if (existing != new PostedHour(usage.CustomerId, price, usage.AssignmentId))
                throw new InvalidOperationException("Conflicting billing effect for this hour.");
            return false;
        }
        await db.Write("""
            INSERT INTO ledger_entries (id, customer_id, kind, amount, occurred_at, resource_id)
            VALUES (@ledgerId, @customerId, @ledgerKind, -@price, @startsAt, @id);
            INSERT INTO billing_hours (resource_kind, resource_id, hour_start, hour_end, customer_id,
                price, source_assignment_id, ledger_entry_id)
            VALUES (@kind, @id, @startsAt, @startsAt + interval '1 hour', @customerId, @price, @assignmentId, @ledgerId);
            """, parameters, ct, tx);
        return true;
    }
}
