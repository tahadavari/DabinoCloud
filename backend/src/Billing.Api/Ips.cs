using Npgsql;

namespace Billing.Api;

internal sealed record TransferIpInput(Guid? ServerId, long ExpectedVersion);
internal sealed record PoolIp(Guid Id, long Version);
internal sealed record ActiveAssignment(Guid ServerId, Guid CustomerId, DateTime StartsAt);

internal static class Ips
{
    private const int InventoryLock = 41875022;

    public static void Map(RouteGroupBuilder api)
    {
        api.MapGet("/ips", List);
        api.MapGet("/ips/{id}/history", History);
        api.MapPut("/ips/{id}/assignment", Transfer).RequireAuthorization(Staff.Manage);
        api.MapPost("/servers/{id}/ips", Allocate).RequireAuthorization(Staff.Manage);
    }

    internal static Task<int> LockInventory(NpgsqlConnection db, NpgsqlTransaction tx, CancellationToken ct, bool shared = false)
    {
        var sql = shared ? "SELECT pg_advisory_xact_lock_shared(@key)" : "SELECT pg_advisory_xact_lock(@key)";
        return db.Write(sql, new { key = InventoryLock }, ct, tx);
    }

    internal static async Task<Guid> Reserve(NpgsqlConnection db, NpgsqlTransaction tx, Guid server, Guid customer,
        DateTime now, CancellationToken ct)
    {
        var ip = await db.One<Guid>("""
            SELECT i.id FROM ip_addresses i WHERE NOT EXISTS (SELECT 1 FROM ip_assignments a
                WHERE a.ip_id = i.id AND a.ends_at IS NULL) ORDER BY i.address LIMIT 1
            """, null, ct, tx);
        if (ip == Guid.Empty) throw RequestProblem.Conflict("No IP address is available.");
        await Open(db, tx, ip, server, customer, now, ct);
        return ip;
    }

    internal static Task<int> ReleaseAll(NpgsqlConnection db, NpgsqlTransaction tx, Guid server, DateTime stop,
        CancellationToken ct) => db.Write("""
        WITH closed AS (
            UPDATE ip_assignments SET ends_at = greatest(starts_at, @stop)
            WHERE server_id = @server AND ends_at IS NULL RETURNING ip_id
        ) UPDATE ip_addresses SET version = version + 1 WHERE id IN (SELECT ip_id FROM closed)
        """, new { server, stop }, ct, tx);

    private static Task<int> Open(NpgsqlConnection db, NpgsqlTransaction tx, Guid ip, Guid server, Guid customer,
        DateTime now, CancellationToken ct) => db.Write("""
        WITH updated AS (UPDATE ip_addresses SET version = version + 1 WHERE id = @ip RETURNING version)
        INSERT INTO ip_assignments (ip_id, server_id, customer_id, version, starts_at)
        SELECT @ip, @server, @customer, version, @now FROM updated
        """, new { ip, server, customer, now }, ct, tx);

    private static async Task<IResult> Allocate(Guid id, NpgsqlDataSource source, BusinessClock clock, CancellationToken ct)
    {
        await using var db = await source.OpenConnectionAsync(ct);
        await using var tx = await db.BeginTransactionAsync(ct);
        await LockInventory(db, tx, ct);
        var server = await Servers.Find(db, id, tx, ct);
        if (server.State != "running") throw RequestProblem.Conflict("Only a running server can receive an IP.");
        var ip = await Reserve(db, tx, id, server.CustomerId, await clock.UtcNow(db, tx, ct), ct);
        await tx.CommitAsync(ct);
        return Results.Created($"/api/ips/{ip}/history", new { id = ip });
    }

    private static async Task<IResult> Transfer(Guid id, TransferIpInput input, NpgsqlDataSource source,
        BusinessClock clock, ILogger<TransferIpInput> logger, CancellationToken ct)
    {
        if (input.ExpectedVersion < 0 || input.ServerId == Guid.Empty) throw RequestProblem.Bad("Invalid assignment request.");
        await using var db = await source.OpenConnectionAsync(ct);
        await using var tx = await db.BeginTransactionAsync(ct);
        await LockInventory(db, tx, ct);
        var ip = await db.One<PoolIp>("SELECT id, version FROM ip_addresses WHERE id = @id FOR UPDATE", new { id }, ct, tx)
            ?? throw RequestProblem.Missing("IP not found.");
        if (ip.Version != input.ExpectedVersion)
        {
            logger.LogInformation("IP assignment conflict for IP {IpId}, expected version {ExpectedVersion}, current {Version}",
                id, input.ExpectedVersion, ip.Version);
            throw RequestProblem.Conflict("The IP assignment changed. Refresh and retry.");
        }
        var current = await db.One<ActiveAssignment>("""
            SELECT server_id AS "ServerId", customer_id AS "CustomerId", starts_at AS "StartsAt"
            FROM ip_assignments WHERE ip_id = @id AND ends_at IS NULL
            """, new { id }, ct, tx);
        if (current?.ServerId == input.ServerId) return Results.NoContent();
        var now = await clock.UtcNow(db, tx, ct);
        if (current is not null)
        {
            var from = await Servers.Find(db, current.ServerId, tx, ct);
            var count = await db.One<long>("SELECT count(*) FROM ip_assignments WHERE server_id = @server AND ends_at IS NULL",
                new { server = from.Id }, ct, tx);
            if (from.State != "running" || count <= 1)
                throw RequestProblem.Conflict("The source server must be running and retain at least one IP.");
            await db.Write("UPDATE ip_assignments SET ends_at = greatest(starts_at, @now) WHERE ip_id = @id AND ends_at IS NULL",
                new { now, id }, ct, tx);
        }
        if (input.ServerId is Guid destination)
        {
            var to = await Servers.Find(db, destination, tx, ct);
            if (to.State != "running") throw RequestProblem.Conflict("The destination must be running.");
            await Open(db, tx, id, destination, to.CustomerId, now, ct);
        }
        else
        {
            await db.Write("UPDATE ip_addresses SET version = version + 1 WHERE id = @id", new { id }, ct, tx);
        }
        await tx.CommitAsync(ct);
        return Results.NoContent();
    }

    private static async Task<IResult> List(HttpRequest request, NpgsqlDataSource source, CancellationToken ct)
    {
        Inputs.CheckQuery(request.Query);
        await using var db = await source.OpenConnectionAsync(ct);
        return Results.Ok(await db.Many<dynamic>("""
            SELECT i.id, host(i.address) AS address, i.version::text AS version, a.server_id AS "serverId",
                a.customer_id AS "customerId", s.name AS "serverName", c.name AS "customerName"
            FROM ip_addresses i LEFT JOIN ip_assignments a ON i.id = a.ip_id AND a.ends_at IS NULL
            LEFT JOIN servers s ON s.id = a.server_id LEFT JOIN customers c ON c.id = a.customer_id ORDER BY i.address
            """, null, ct));
    }

    private static async Task<IResult> History(Guid id, HttpRequest request, NpgsqlDataSource source, CancellationToken ct)
    {
        Inputs.CheckQuery(request.Query);
        await using var db = await source.OpenConnectionAsync(ct);
        if (!await db.One<bool>("SELECT EXISTS (SELECT 1 FROM ip_addresses WHERE id = @id)", new { id }, ct))
            throw RequestProblem.Missing("IP not found.");
        return Results.Ok(await db.Many<dynamic>("""
            SELECT a.id, a.server_id AS "serverId", s.name AS "serverName", a.customer_id AS "customerId",
                c.name AS "customerName", a.version::text AS version, a.starts_at AS "startsAt", a.ends_at AS "endsAt"
            FROM ip_assignments a JOIN servers s ON s.id = a.server_id JOIN customers c ON c.id = a.customer_id
            WHERE a.ip_id = @id ORDER BY a.version DESC LIMIT 200
            """, new { id }, ct));
    }
}
