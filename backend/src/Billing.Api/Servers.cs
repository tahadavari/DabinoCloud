using Npgsql;

namespace Billing.Api;

internal sealed record CreateServerInput(Guid CustomerId, string Name);
internal sealed record ServerState(Guid Id, Guid CustomerId, string State, string DesiredState);

internal static class Servers
{
    private static readonly Dictionary<string, string> SortFields = new()
    {
        ["createdAt"] = "s.created_at", ["name"] = "s.name", ["status"] = "s.state"
    };
    private static readonly string[] States = ["pending", "provisioning", "running", "terminating", "terminated", "failed"];
    internal const string Projection = """
        s.id, s.customer_id AS "customerId", c.name AS "customerName", s.name, s.state AS status,
        s.desired_state AS "desiredStatus", s.created_at AS "createdAt", s.running_at AS "runningAt",
        s.stopped_at AS "stoppedAt"
        """;

    public static void Map(RouteGroupBuilder api)
    {
        var group = api.MapGroup("/servers");
        group.MapGet("/", List);
        group.MapGet("/{id}", Detail);
        group.MapPost("/", Create).RequireAuthorization(Staff.Manage);
        group.MapPost("/{id}/terminate", Terminate).RequireAuthorization(Staff.Manage);
    }

    private static async Task<IResult> List(HttpRequest request, NpgsqlDataSource source, CancellationToken ct)
    {
        var query = Inputs.List(request.Query, SortFields, "customerId", "status");
        var customer = Inputs.OptionalId(request.Query.Optional("customerId"));
        var status = request.Query.Optional("status");
        if (status is not null && !States.Contains(status)) throw RequestProblem.Bad("Unknown server status.");
        const string where = """
            FROM servers s JOIN customers c ON c.id = s.customer_id
            WHERE (@search IS NULL OR strpos(lower(s.name), lower(@search)) > 0)
              AND (@customer IS NULL OR s.customer_id = @customer) AND (@status IS NULL OR s.state = @status)
            """;
        var parameters = new { query.Search, customer, status, query.Limit, query.Offset };
        await using var db = await source.OpenConnectionAsync(ct);
        var items = await db.Many<dynamic>($"""
            SELECT {Projection}, (SELECT count(*) FROM ip_assignments WHERE server_id = s.id AND ends_at IS NULL) AS "ipCount"
            {where} ORDER BY {query.Sort} {query.Direction}, s.id LIMIT @limit OFFSET @offset
            """, parameters, ct);
        var total = await db.One<long>($"SELECT count(*) {where}", parameters, ct);
        return Results.Ok(new { items, total, query.Page, query.Limit });
    }

    private static async Task<IResult> Create(CreateServerInput input, HttpContext context, NpgsqlDataSource source,
        BusinessClock clock, CancellationToken ct)
    {
        var name = Inputs.Text(input.Name, 120, "Name");
        var id = Inputs.OptionalId(context.Request.Headers["Idempotency-Key"].ToString()) ?? throw RequestProblem.Bad("Missing request ID.");
        var customer = input.CustomerId;
        await using var db = await source.OpenConnectionAsync(ct);
        await using var tx = await db.BeginTransactionAsync(ct);
        await Ips.LockInventory(db, tx, ct);
        var prior = await db.One<CreateServerInput>("""
            SELECT customer_id AS "CustomerId", name FROM servers WHERE id = @id
            """, new { id }, ct, tx);
        if (prior is not null)
        {
            if (prior.CustomerId != customer || prior.Name != name)
                throw RequestProblem.Conflict("Request ID already belongs to a different server.");
            return Results.Accepted($"/api/servers/{id}", new { id });
        }
        await Customers.RequireCustomer(db, customer, ct, tx);
        var now = await clock.UtcNow(db, tx, ct);
        await db.Write("""
            INSERT INTO servers (id, customer_id, name, state, desired_state, created_at)
            VALUES (@id, @customer, @name, 'pending', 'running', @now);
            INSERT INTO infrastructure_operations (id, server_id, action, status) VALUES (@operation, @id, 'create', 'pending');
            """, new { id, customer, name, now, operation = Guid.NewGuid() }, ct, tx);
        await Ips.Reserve(db, tx, id, customer, now, ct);
        await tx.CommitAsync(ct);
        return Results.Accepted($"/api/servers/{id}", new { id });
    }

    private static async Task<IResult> Terminate(Guid id, NpgsqlDataSource source, CancellationToken ct)
    {
        await using var db = await source.OpenConnectionAsync(ct);
        await using var tx = await db.BeginTransactionAsync(ct);
        await Ips.LockInventory(db, tx, ct);
        var server = await Find(db, id, tx, ct);
        if (server.DesiredState == "terminated") return Results.Accepted($"/api/servers/{id}", new { id });
        await db.Write("""
            UPDATE servers SET state = 'terminating', desired_state = 'terminated' WHERE id = @id;
            INSERT INTO infrastructure_operations (id, server_id, action, status) VALUES (@operation, @id, 'delete', 'pending');
            """, new { id, operation = Guid.NewGuid() }, ct, tx);
        await tx.CommitAsync(ct);
        return Results.Accepted($"/api/servers/{id}", new { id });
    }

    internal static async Task<ServerState> Find(NpgsqlConnection db, Guid id, NpgsqlTransaction tx, CancellationToken ct) =>
        await db.One<ServerState>("""
            SELECT id, customer_id AS "CustomerId", state, desired_state AS "DesiredState" FROM servers WHERE id = @id
            """, new { id }, ct, tx) ?? throw RequestProblem.Missing("Server not found.");

    private static async Task<IResult> Detail(Guid id, HttpRequest request, NpgsqlDataSource source, CancellationToken ct)
    {
        Inputs.CheckQuery(request.Query);
        await using var db = await source.OpenConnectionAsync(ct);
        var parameters = new { id };
        var server = await db.One<dynamic>($"""
            SELECT {Projection} FROM servers s JOIN customers c ON c.id = s.customer_id WHERE s.id = @id
            """, parameters, ct) ?? throw RequestProblem.Missing("Server not found.");
        var assignments = await db.Many<dynamic>("""
            SELECT i.id AS "ipId", host(i.address) AS address, i.version::text AS "currentVersion", a.version::text AS version,
                a.starts_at AS "startsAt", a.ends_at AS "endsAt", a.customer_id AS "customerId"
            FROM ip_assignments a JOIN ip_addresses i ON i.id = a.ip_id WHERE a.server_id = @id
            ORDER BY a.starts_at DESC, a.version DESC LIMIT 200
            """, parameters, ct);
        var billing = await db.Many<dynamic>("""
            SELECT h.resource_kind AS "resourceKind", h.resource_id AS "resourceId", h.hour_start AS "hourStart",
                h.hour_end AS "hourEnd", h.price::text AS price, h.customer_id AS "customerId",
                h.ledger_entry_id AS "ledgerEntryId"
            FROM billing_hours h LEFT JOIN ip_assignments a ON a.id = h.source_assignment_id
            WHERE (h.resource_kind = 'server' AND h.resource_id = @id) OR a.server_id = @id
            ORDER BY h.hour_start DESC LIMIT 200
            """, parameters, ct);
        var operations = await db.Many<dynamic>("""
            SELECT id, action, status, attempts, last_error AS "lastError"
            FROM infrastructure_operations WHERE server_id = @id ORDER BY action
            """, parameters, ct);
        return Results.Ok(new { server, assignments, billing, operations });
    }
}
