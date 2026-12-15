using System.Data;
using System.Globalization;
using Npgsql;

namespace Billing.Api;

internal sealed record ReplayEntry(Guid Id, Guid CustomerId, string CustomerName, string Kind, string Amount,
    DateTime OccurredAt, Guid? OriginalEntryId, string? Actor, string? Note);

internal sealed record ReplayHour(Guid LedgerEntryId, string ResourceKind, Guid ResourceId, string ResourceName,
    DateTime HourStart, DateTime HourEnd, Guid CustomerId, string CustomerName, string Price, Guid? AssignmentId,
    Guid ServerId, string ServerName);

internal sealed record ReplayAssignment(Guid Id, Guid IpId, string Address, long Version, Guid ServerId,
    string ServerName, Guid CustomerId, string CustomerName, DateTime StartsAt, DateTime? EndsAt);

internal sealed record ReplayServer(Guid Id, string Name, string State, DateTime CreatedAt, DateTime? RunningAt, DateTime? StoppedAt);

internal static class BillingReplay
{
    private const int PageHours = 6;

    private const string EntrySql = """
        SELECT e.id, e.customer_id AS CustomerId, c.name AS CustomerName, e.kind, e.amount::text AS amount,
            e.occurred_at AS OccurredAt, e.original_entry_id AS OriginalEntryId, e.actor, e.note
        FROM ledger_entries e JOIN customers c ON c.id = e.customer_id WHERE e.id = @id
        """;

    private const string HourSql = """
        SELECT h.ledger_entry_id AS LedgerEntryId, h.resource_kind AS ResourceKind, h.resource_id AS ResourceId,
            COALESCE(host(i.address), s.name) AS ResourceName, h.hour_start AS HourStart, h.hour_end AS HourEnd,
            h.customer_id AS CustomerId, c.name AS CustomerName, h.price::text AS price,
            h.source_assignment_id AS AssignmentId, s.id AS ServerId, s.name AS ServerName
        FROM billing_hours h JOIN customers c ON c.id = h.customer_id
        LEFT JOIN ip_assignments a ON a.id = h.source_assignment_id
        LEFT JOIN ip_addresses i ON i.id = a.ip_id
        JOIN servers s ON s.id = CASE WHEN h.resource_kind = 'server' THEN h.resource_id ELSE a.server_id END
        """;

    public static void Map(RouteGroupBuilder api) => api.MapGet("/ledger/{id}/replay", Read);

    private static async Task<IResult> Read(Guid id, HttpRequest request, NpgsqlDataSource source,
        IBusinessClock clock, CancellationToken ct)
    {
        Inputs.CheckQuery(request.Query, "window");
        var windowText = request.Query.Optional("window") ?? "0";
        if (!int.TryParse(windowText, NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out var window))
            throw RequestProblem.Bad("Invalid replay window.");

        var observedAt = await clock.UtcNow(ct);
        await using var db = await source.OpenConnectionAsync(ct);
        await using var tx = await db.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        await db.Write("SET TRANSACTION READ ONLY", null, ct, tx);

        var entry = await db.One<ReplayEntry>(EntrySql, new { id }, ct, tx)
            ?? throw RequestProblem.Missing("Ledger entry not found.");
        var original = entry.OriginalEntryId is Guid originalId
            ? await db.One<ReplayEntry>(EntrySql, new { id = originalId }, ct, tx)
            : null;
        var anchor = await db.One<ReplayHour>(HourSql + "\nWHERE h.ledger_entry_id = @entryId",
            new { entryId = original?.Id ?? entry.Id }, ct, tx);
        if (anchor is null) return Results.Ok(new { entry, original, timeline = (object?)null });

        DateTime startsAt;
        DateTime endsAt;
        try
        {
            startsAt = anchor.HourStart.AddHours((long)window * PageHours - 2);
            endsAt = startsAt.AddHours(PageHours);
        }
        catch (ArgumentOutOfRangeException)
        {
            throw RequestProblem.Bad("Replay window is outside the supported date range.");
        }

        var scope = new { anchor.ResourceKind, anchor.ResourceId, startsAt, endsAt };
        var assignments = (await db.Many<ReplayAssignment>("""
            SELECT a.id, a.ip_id AS IpId, host(i.address) AS address, a.version, a.server_id AS ServerId,
                s.name AS ServerName, a.customer_id AS CustomerId, c.name AS CustomerName,
                a.starts_at AS StartsAt, a.ends_at AS EndsAt
            FROM ip_assignments a JOIN ip_addresses i ON i.id = a.ip_id JOIN servers s ON s.id = a.server_id
            JOIN customers c ON c.id = a.customer_id
            WHERE a.starts_at < @endsAt AND (a.ends_at IS NULL OR a.ends_at >= @startsAt)
              AND (CASE WHEN @resourceKind = 'ip' THEN a.ip_id = @resourceId ELSE EXISTS (
                  SELECT 1 FROM ip_assignments related WHERE related.server_id = @resourceId AND related.ip_id = a.ip_id
                      AND related.starts_at < @endsAt AND (related.ends_at IS NULL OR related.ends_at >= @startsAt)
              ) END)
            ORDER BY i.address, a.starts_at, a.version
            """, scope, ct, tx)).ToArray();

        var ipIds = assignments.Select(item => item.IpId).Distinct().ToArray();
        var hours = (await db.Many<ReplayHour>(HourSql + "\n" + """
            WHERE h.hour_start < @endsAt AND h.hour_end > @startsAt AND (
                (h.resource_kind = @resourceKind AND h.resource_id = @resourceId)
                OR (@resourceKind = 'server' AND h.resource_kind = 'ip' AND h.resource_id = ANY(@ipIds)))
            ORDER BY h.hour_start, h.resource_kind DESC, h.resource_id
            """, new { scope.ResourceKind, scope.ResourceId, startsAt, endsAt, ipIds }, ct, tx)).ToArray();

        var serverIds = assignments.Select(item => item.ServerId).Concat(hours.Select(hour => hour.ServerId))
            .Append(anchor.ServerId).Distinct().ToArray();
        var servers = (await db.Many<ReplayServer>("""
            SELECT id, name, state, created_at AS CreatedAt, running_at AS RunningAt, stopped_at AS StoppedAt
            FROM servers WHERE id = ANY(@serverIds) ORDER BY name, id
            """, new { serverIds }, ct, tx)).ToArray();

        var firstHour = await db.One<DateTime?>("""
            SELECT min(hour_start) FROM billing_hours WHERE resource_kind = @resourceKind AND resource_id = @resourceId
            """, scope, ct, tx);
        var firstAssignment = anchor.ResourceKind == "ip" ? await db.One<DateTime?>("""
            SELECT min(starts_at) FROM ip_assignments WHERE ip_id = @resourceId
            """, scope, ct, tx) : null;
        var earliest = firstAssignment ?? servers.Single(server => server.Id == anchor.ServerId).CreatedAt;
        if (firstHour is DateTime first && first < earliest) earliest = first;

        return Results.Ok(new { entry, original, timeline = new
        {
            anchor, window, startsAt, endsAt, observedAt,
            hasPrevious = window > 0 || startsAt > earliest,
            hasNext = window < 0 || endsAt <= observedAt,
            hours, servers, assignments
        } });
    }
}
