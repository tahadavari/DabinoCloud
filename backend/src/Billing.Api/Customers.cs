using System.ComponentModel.DataAnnotations;
using Npgsql;

namespace Billing.Api;

internal sealed record CustomerInput(string Name, string Email);
internal sealed record FinancialInput(long Amount, Guid? OriginalEntryId, string? Note);
internal sealed record LedgerResult(Guid Id, long Amount, Guid? OriginalEntryId, string? Note, DateTime OccurredAt);

internal static class Customers
{
    private static readonly Dictionary<string, string> SortFields = new()
    {
        ["createdAt"] = "c.created_at", ["name"] = "c.name", ["email"] = "c.email"
    };
    private static readonly string[] Statuses = ["active", "verified", "flagged", "suspended"];
    private const string CustomerFields = """
        c.id, c.name, c.email, c.created_at AS "createdAt", ARRAY(
            SELECT status FROM customer_status_assignments WHERE customer_id = c.id ORDER BY status
        ) AS statuses
        """;

    public static void Map(RouteGroupBuilder api)
    {
        var group = api.MapGroup("/customers");
        group.MapGet("/", List);
        group.MapGet("/{id}", Detail);
        group.MapPost("/", Create).RequireAuthorization(Staff.Manage);
        group.MapPut("/{id}/statuses/{status}", (Guid id, string status, NpgsqlDataSource db, CancellationToken ct) =>
            SetStatus(id, status, true, db, ct)).RequireAuthorization(Staff.Manage);
        group.MapDelete("/{id}/statuses/{status}", (Guid id, string status, NpgsqlDataSource db, CancellationToken ct) =>
            SetStatus(id, status, false, db, ct)).RequireAuthorization(Staff.Manage);
        group.MapPost("/{id}/top-ups", (Guid id, FinancialInput input, HttpContext http, NpgsqlDataSource db,
            IBusinessClock clock, CancellationToken ct) => MoveMoney(id, input, "top_up", http, db, clock, ct))
            .RequireAuthorization(Staff.Owner);
        group.MapPost("/{id}/refunds", (Guid id, FinancialInput input, HttpContext http, NpgsqlDataSource db,
            IBusinessClock clock, CancellationToken ct) => MoveMoney(id, input, "refund", http, db, clock, ct))
            .RequireAuthorization(Staff.Owner);
        group.MapGet("/{id}/ledger", Ledger);
    }

    private static async Task<IResult> Create(CustomerInput input, NpgsqlDataSource source, IBusinessClock clock,
        CancellationToken ct)
    {
        var name = Inputs.Text(input.Name, 120, "Name");
        var email = Inputs.Text(input.Email, 254, "Email").ToLowerInvariant();
        if (!new EmailAddressAttribute().IsValid(email)) throw RequestProblem.Bad("Invalid email address.");
        var id = Guid.NewGuid();
        var now = await clock.UtcNow(ct);
        await using var db = await source.OpenConnectionAsync(ct);
        await db.Write("INSERT INTO customers (id, name, email, created_at) VALUES (@id, @name, @email, @now)",
            new { id, name, email, now }, ct);
        return Results.Created($"/api/customers/{id}", new { id, name, email, createdAt = now });
    }

    private static async Task<IResult> List(HttpRequest request, NpgsqlDataSource source, CancellationToken ct)
    {
        var query = Inputs.List(request.Query, SortFields, "status");
        var status = request.Query.Optional("status");
        if (status is not null && !Statuses.Contains(status)) throw RequestProblem.Bad("Unknown customer status.");
        const string where = """
            WHERE (@search IS NULL OR strpos(lower(c.name), lower(@search)) > 0
                OR strpos(lower(c.email), lower(@search)) > 0)
              AND (@status IS NULL OR EXISTS (SELECT 1 FROM customer_status_assignments
                WHERE customer_id = c.id AND status = @status))
            """;
        var parameters = new { query.Search, status, query.Limit, query.Offset };
        await using var db = await source.OpenConnectionAsync(ct);
        var items = await db.Many<dynamic>($"""
            SELECT {CustomerFields} FROM customers c {where}
            ORDER BY {query.Sort} {query.Direction}, c.id LIMIT @limit OFFSET @offset
            """, parameters, ct);
        var total = await db.One<long>($"SELECT count(*) FROM customers c {where}", parameters, ct);
        return Results.Ok(new { items, total, query.Page, query.Limit });
    }

    private static async Task<IResult> Detail(Guid id, HttpRequest request, NpgsqlDataSource source, CancellationToken ct)
    {
        Inputs.CheckQuery(request.Query);
        await using var db = await source.OpenConnectionAsync(ct);
        var customer = await db.One<dynamic>($"""
            SELECT {CustomerFields}, COALESCE((SELECT sum(amount) FROM ledger_entries WHERE customer_id = c.id), 0)::text
                AS "balance" FROM customers c WHERE c.id = @id
            """, new { id }, ct) ?? throw RequestProblem.Missing("Customer not found.");
        return Results.Ok(customer);
    }

    private static async Task<IResult> Ledger(Guid id, HttpRequest request, NpgsqlDataSource source, CancellationToken ct)
    {
        Inputs.CheckQuery(request.Query, "before");
        DateTime? before = null;
        if (request.Query.Optional("before") is { } input)
        {
            if (!DateTimeOffset.TryParseExact(input, ["yyyy-MM-dd'T'HH:mm:ss'Z'", "yyyy-MM-dd'T'HH:mm:ss.FFFFFFF'Z'"],
                    System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.AssumeUniversal,
                    out var timestamp))
                throw RequestProblem.Bad("Before must be an ISO UTC timestamp.");
            before = timestamp.UtcDateTime;
        }
        await using var db = await source.OpenConnectionAsync(ct);
        await RequireCustomer(db, id, ct);
        var entries = await db.Many<dynamic>("""
            SELECT id, kind, amount::text AS amount, occurred_at AS "occurredAt", resource_id AS "resourceId",
                original_entry_id AS "originalEntryId", actor, note
            FROM ledger_entries WHERE customer_id = @id AND (@before::timestamptz IS NULL OR occurred_at < @before)
            ORDER BY occurred_at DESC, id LIMIT 200
            """, new { id, before }, ct);
        return Results.Ok(entries);
    }

    private static async Task<IResult> SetStatus(Guid id, string status, bool active, NpgsqlDataSource source,
        CancellationToken ct)
    {
        if (!Statuses.Contains(status)) throw RequestProblem.Bad("Unknown customer status.");
        await using var db = await source.OpenConnectionAsync(ct);
        await RequireCustomer(db, id, ct);
        var sql = active
            ? "INSERT INTO customer_status_assignments (customer_id, status) VALUES (@id, @status) ON CONFLICT DO NOTHING"
            : "DELETE FROM customer_status_assignments WHERE customer_id = @id AND status = @status";
        await db.Write(sql, new { id, status }, ct);
        return Results.NoContent();
    }

    internal static async Task RequireCustomer(NpgsqlConnection db, Guid id, CancellationToken ct,
        NpgsqlTransaction? transaction = null)
    {
        if (!await db.One<bool>("SELECT EXISTS (SELECT 1 FROM customers WHERE id = @id)", new { id }, ct, transaction))
            throw RequestProblem.Missing("Customer not found.");
    }

    private static async Task<IResult> MoveMoney(Guid customer, FinancialInput input, string kind, HttpContext context,
        NpgsqlDataSource source, IBusinessClock clock, CancellationToken ct)
    {
        var key = Inputs.Idempotency(context);
        var note = input.Note is null ? null : Inputs.Text(input.Note, 300, "Note");
        var original = input.OriginalEntryId;
        if (input.Amount <= 0 || ((kind == "refund") != original.HasValue))
            throw RequestProblem.Bad("Provide a positive amount and the original entry ID for a refund.");
        var entryId = Guid.NewGuid();
        var now = await clock.UtcNow(ct);
        await using var db = await source.OpenConnectionAsync(ct);
        await using var tx = await db.BeginTransactionAsync(ct);
        if (await db.One<Guid>("SELECT id FROM customers WHERE id = @customer FOR UPDATE", new { customer }, ct, tx)
            == Guid.Empty) throw RequestProblem.Missing("Customer not found.");

        var values = new { entryId, customer, kind, input.Amount, now, key, original, actor = context.User.Identity!.Name, note };
        var entry = await db.One<LedgerResult>("""
            SELECT id, amount, original_entry_id AS "OriginalEntryId", note, occurred_at AS "OccurredAt"
            FROM ledger_entries WHERE customer_id = @customer AND kind = @kind AND idempotency_key = @key
            """, values, ct, tx);
        if (entry is not null && (entry.Amount != input.Amount || entry.OriginalEntryId != original || entry.Note != note))
            throw RequestProblem.Conflict("Idempotency-Key is already associated with a different request.");
        if (entry is null)
        {
            if (original is not null)
            {
                var refundable = await db.One<decimal?>("""
                    SELECT -amount::numeric - COALESCE((SELECT sum(amount) FROM ledger_entries WHERE original_entry_id = debit.id), 0)
                    FROM ledger_entries debit WHERE debit.id = @original AND customer_id = @customer AND amount < 0
                    """, values, ct, tx);
                if (refundable is null) throw RequestProblem.Missing("Original usage charge not found.");
                if (refundable < input.Amount) throw RequestProblem.Conflict("Refund exceeds the remaining charge.");
            }
            entry = await db.One<LedgerResult>("""
                INSERT INTO ledger_entries (id, customer_id, kind, amount, occurred_at, idempotency_key, original_entry_id, actor, note)
                VALUES (@entryId, @customer, @kind, @amount, @now, @key, @original, @actor, @note)
                RETURNING id, amount, original_entry_id AS "OriginalEntryId", note, occurred_at AS "OccurredAt"
                """, values, ct, tx);
        }
        await tx.CommitAsync(ct);
        return Results.Ok(new { entry!.Id, amount = entry.Amount.ToString(System.Globalization.CultureInfo.InvariantCulture),
            entry.OriginalEntryId, entry.Note, entry.OccurredAt });
    }
}
