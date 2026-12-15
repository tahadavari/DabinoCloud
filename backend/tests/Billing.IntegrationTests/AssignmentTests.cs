using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Billing.Api;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;

namespace Billing.IntegrationTests;

public sealed class AssignmentTests(PostgresFixture fixture) : IClassFixture<PostgresFixture>
{
    private readonly CancellationToken ct = CancellationToken.None;

    [Theory]
    [InlineData((int)BillingCheckpoint.BeforeCommit, 0, 0)]
    [InlineData((int)BillingCheckpoint.AfterCommit, 0, 1)]
    [InlineData((int)BillingCheckpoint.BeforeCommit, 2, 2)]
    public async Task ConcurrentWorkersRecoverEveryHourAfterInterruptedBilling(int phase, int failAt, int preserved)
    {
        var start = await Now();
        var server = await AddServer(start, start.AddHours(3).AddMinutes(1));
        var billing = fixture.App.Services.GetRequiredService<BillingEngine>();
        await Assert.ThrowsAsync<IOException>(() => billing.Process("server", server.Id, start.AddHours(7), ct, (step, index) =>
        {
            if ((int)step == phase && index == failAt) throw new IOException("Test interruption");
        }));
        await using var connection = await fixture.Data.OpenConnectionAsync(ct);
        Assert.Equal(preserved, await CountCharges(connection, server.Id));

        var release = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        async Task<int> Worker()
        {
            await release.Task;
            return await billing.Process("server", server.Id, start.AddHours(7), ct);
        }
        var left = Worker();
        var right = Worker();
        release.SetResult();
        Assert.Equal(4 - preserved, (await Task.WhenAll(left, right)).Sum());
        Assert.Equal(0, await billing.Process("server", server.Id, start.AddHours(7), ct));
        var hours = await connection.Many<DateTime>("""
            SELECT hour_start FROM billing_hours WHERE resource_id = @id ORDER BY hour_start
            """, new { id = server.Id }, ct);
        Assert.Equal(Enumerable.Range(0, 4).Select(index => start.AddHours(index)), hours);
        Assert.Equal(-160, await connection.One<long>("""
            SELECT sum(amount)::bigint FROM ledger_entries WHERE customer_id = @customer
            """, new { customer = server.Customer }, ct));
    }

    [Fact]
    public async Task CompetingTransfersKeepOneHistoryAndOnePayerPerHour()
    {
        var now = await Now();
        var start = now.AddMinutes(-20);
        var source = await AddServer(start);
        var first = await AddServer(start);
        var second = await AddServer(start);
        await using var db = await fixture.Data.OpenConnectionAsync(ct);
        var ip = await AddIp(db, source, start);
        await AddIp(db, source, start);
        await AddIp(db, first, start);
        await AddIp(db, second, start);
        using var client = await Login("owner");
        var csrf = await Csrf(client);
        var results = await Task.WhenAll(Send(client, $"/api/ips/{ip}/assignment", new { serverId = first.Id, expectedVersion = 1 }, csrf, HttpMethod.Put),
            Send(client, $"/api/ips/{ip}/assignment", new { serverId = second.Id, expectedVersion = 1 }, csrf, HttpMethod.Put));
        Assert.Equal(new[] { HttpStatusCode.NoContent, HttpStatusCode.Conflict }, results.Select(result => result.StatusCode).Order());
        foreach (var response in results) response.Dispose();
        var payer = await db.One<Guid>("SELECT customer_id FROM ip_assignments WHERE ip_id = @ip AND ends_at IS NULL", new { ip }, ct);
        Assert.Contains(payer, new[] { first.Customer, second.Customer });

        var overlap = await Assert.ThrowsAsync<PostgresException>(() => db.Write("""
            INSERT INTO ip_assignments (ip_id, server_id, customer_id, version, starts_at, ends_at)
            VALUES (@ip, @server, @customer, 3, @start, @until)
            """, new { ip, server = first.Id, customer = first.Customer, start, until = start.AddMinutes(2) }, ct));
        Assert.Equal("23P01", overlap.SqlState);

        var billing = fixture.App.Services.GetRequiredService<BillingEngine>();
        await billing.Process("ip", ip, start.AddHours(1).AddMinutes(1), ct);
        Assert.Equal(new[] { source.Customer, payer }, await db.Many<Guid>("""
            SELECT customer_id FROM billing_hours WHERE resource_id = @ip ORDER BY hour_start
            """, new { ip }, ct));
        Assert.Equal(2, await CountCharges(db, ip));
        using var stale = await Send(client, $"/api/ips/{ip}/assignment", new { serverId = first.Id, expectedVersion = 1 }, csrf, HttpMethod.Put);
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
    }

    [Fact]
    public async Task ReplayUsesRecordedPayersAfterTransferAndFollowsRefundsToOriginalCharge()
    {
        var movedAt = await Now();
        var start = movedAt.AddMinutes(-20);
        var from = await AddServer(start);
        var to = await AddServer(start);
        await using var db = await fixture.Data.OpenConnectionAsync(ct);
        var ip = await AddIp(db, from, start);
        await AddIp(db, from, start);
        await AddIp(db, to, start);
        using var owner = await Login("owner");
        var csrf = await Csrf(owner);
        using var move = await Send(owner, $"/api/ips/{ip}/assignment", new { serverId = to.Id, expectedVersion = 1 }, csrf, HttpMethod.Put);
        move.EnsureSuccessStatusCode();
        var engine = fixture.App.Services.GetRequiredService<BillingEngine>();
        Assert.Equal(2, await engine.Process("ip", ip, start.AddMinutes(70), ct));
        Assert.Equal(1, await engine.Process("server", from.Id, start.AddMinutes(40), ct));

        var ipDebit = await db.One<Guid>("""
            SELECT ledger_entry_id FROM billing_hours WHERE resource_id = @ip AND customer_id = @customer
            """, new { ip, customer = from.Customer }, ct);
        var serverDebit = await db.One<Guid>("SELECT ledger_entry_id FROM billing_hours WHERE resource_id = @id", new { from.Id }, ct);
        await db.Write("UPDATE servers SET state = 'terminating', desired_state = 'terminated' WHERE id = @id", new { from.Id }, ct);
        using var viewer = await Login("viewer");
        using var anonymous = fixture.App.CreateClient();
        using var unauthorized = await anonymous.GetAsync($"/api/ledger/{ipDebit}/replay", ct);
        Assert.Equal(HttpStatusCode.Unauthorized, unauthorized.StatusCode);
        using var invalid = await viewer.GetAsync($"/api/ledger/{ipDebit}/replay?window=1&window=2", ct);
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);

        var replay = await viewer.GetFromJsonAsync<JsonElement>($"/api/ledger/{ipDebit}/replay", ct);
        var timeline = replay.GetProperty("timeline");
        var anchor = timeline.GetProperty("anchor");
        var hours = timeline.GetProperty("hours").EnumerateArray().ToArray();
        var assignments = timeline.GetProperty("assignments").EnumerateArray().ToArray();
        Assert.Equal(ipDebit, anchor.GetProperty("ledgerEntryId").GetGuid());
        Assert.Equal(new[] { from.Customer, to.Customer }, hours.Select(hour => hour.GetProperty("customerId").GetGuid()));
        Assert.Equal(new[] { start, start.AddHours(1) }, hours.Select(hour => hour.GetProperty("hourStart").GetDateTime()));
        Assert.All(hours, hour => Assert.Equal("12", hour.GetProperty("price").GetString()));
        Assert.Equal(movedAt, assignments[0].GetProperty("endsAt").GetDateTime());
        Assert.Equal(movedAt, assignments[1].GetProperty("startsAt").GetDateTime());
        Assert.Equal(assignments[0].GetProperty("id").GetGuid(), anchor.GetProperty("assignmentId").GetGuid());
        Assert.Equal(new[] { from.Id, to.Id }.Order(), timeline.GetProperty("servers").EnumerateArray()
            .Select(server => server.GetProperty("id").GetGuid()).Order());
        var sourceServer = timeline.GetProperty("servers").EnumerateArray().Single(server => server.GetProperty("id").GetGuid() == from.Id);
        Assert.Equal("terminating", sourceServer.GetProperty("state").GetString());
        Assert.Equal(JsonValueKind.Null, sourceServer.GetProperty("stoppedAt").ValueKind);

        var serverReplay = await viewer.GetFromJsonAsync<JsonElement>($"/api/ledger/{serverDebit}/replay", ct);
        var serverTimeline = serverReplay.GetProperty("timeline");
        Assert.Equal("server", serverTimeline.GetProperty("anchor").GetProperty("resourceKind").GetString());
        Assert.Contains(serverTimeline.GetProperty("hours").EnumerateArray(), hour => hour.GetProperty("ledgerEntryId").GetGuid() == ipDebit);
        var later = await viewer.GetFromJsonAsync<JsonElement>($"/api/ledger/{ipDebit}/replay?window=1", ct);
        Assert.Equal(0, later.GetProperty("timeline").GetProperty("hours").GetArrayLength());

        using var refund = await Send(owner, $"/api/customers/{from.Customer}/refunds", new { amount = 5, originalEntryId = ipDebit }, csrf, key: "replay-refund");
        refund.EnsureSuccessStatusCode();
        var refundId = (await refund.Content.ReadFromJsonAsync<JsonElement>(ct)).GetProperty("id").GetGuid();
        var refunded = await viewer.GetFromJsonAsync<JsonElement>($"/api/ledger/{refundId}/replay", ct);
        Assert.Equal("5", refunded.GetProperty("entry").GetProperty("amount").GetString());
        Assert.Equal(ipDebit, refunded.GetProperty("original").GetProperty("id").GetGuid());
        Assert.Equal(from.Customer, refunded.GetProperty("timeline").GetProperty("anchor").GetProperty("customerId").GetGuid());

        using var topUp = await Send(owner, $"/api/customers/{from.Customer}/top-ups", new { amount = 200 }, csrf, key: "replay-topup");
        topUp.EnsureSuccessStatusCode();
        var topUpId = (await topUp.Content.ReadFromJsonAsync<JsonElement>(ct)).GetProperty("id").GetGuid();
        var credited = await viewer.GetFromJsonAsync<JsonElement>($"/api/ledger/{topUpId}/replay", ct);
        Assert.Equal("top_up", credited.GetProperty("entry").GetProperty("kind").GetString());
        Assert.Equal(JsonValueKind.Null, credited.GetProperty("timeline").ValueKind);
    }

    [Theory]
    [InlineData(0, 0)]
    [InlineData(1, 1)]
    [InlineData(60, 1)]
    [InlineData(61, 2)]
    public async Task BillsOnlyPositiveConfirmedUsageAndRoundsStartedHours(int usageMinutes, int charges)
    {
        var start = await Now();
        var server = await AddServer(start, start.AddMinutes(usageMinutes));
        var engine = fixture.App.Services.GetRequiredService<BillingEngine>();
        Assert.Equal(charges, await engine.Process("server", server.Id, start.AddDays(1), ct));
        await using var db = await fixture.Data.OpenConnectionAsync(ct);
        Assert.Equal(charges, await CountCharges(db, server.Id));
    }

    [Fact]
    public async Task ClockCanAdvanceOnlyForwardAndOnlyWithOwnerPermission()
    {
        using var support = await Login("support");
        using var owner = await Login("owner");
        var before = await Now();
        using var forbidden = await Send(support, "/api/ops/clock", new { minutes = 30 }, await Csrf(support));
        using var backward = await Send(owner, "/api/ops/clock", new { minutes = -1 }, await Csrf(owner));
        Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, backward.StatusCode);
        Assert.Equal(before, await Now());
        using var forward = await Send(owner, "/api/ops/clock", new { minutes = 30 }, await Csrf(owner));
        forward.EnsureSuccessStatusCode();
        Assert.Equal(before.AddMinutes(30), await Now());
    }

    [Fact]
    public async Task ConcurrentRefundsCannotOvercompensateAndRetriesReturnTheCommittedCredit()
    {
        var start = await Now();
        var server = await AddServer(start, start.AddMinutes(1));
        var engine = fixture.App.Services.GetRequiredService<BillingEngine>();
        await engine.Process("server", server.Id, start.AddHours(1), ct);
        await using var db = await fixture.Data.OpenConnectionAsync(ct);
        var original = await db.One<Guid>("SELECT id FROM ledger_entries WHERE resource_id = @id", new { id = server.Id }, ct);
        using var owner = await Login("owner");
        var csrf = await Csrf(owner);
        var path = $"/api/customers/{server.Customer}/refunds";
        var body = new { amount = 30, originalEntryId = original, note = "Refund requested in test" };
        var results = await Task.WhenAll(Send(owner, path, body, csrf, key: "refund-A"), Send(owner, path, body, csrf, key: "refund-B"));
        Assert.Equal(new[] { HttpStatusCode.OK, HttpStatusCode.Conflict }, results.Select(result => result.StatusCode).Order());
        var index = results[0].IsSuccessStatusCode ? 0 : 1;
        using var retry = await Send(owner, path, body, csrf, key: index == 0 ? "refund-A" : "refund-B");
        Assert.Equal(await results[index].Content.ReadAsStringAsync(ct), await retry.Content.ReadAsStringAsync(ct));
        foreach (var result in results) result.Dispose();
        Assert.Equal(-10, await db.One<long>("SELECT sum(amount)::bigint FROM ledger_entries WHERE customer_id = @customer",
            new { server.Customer }, ct));
    }

    [Fact]
    public async Task FailingResourceRemainsEligibleWhileOtherResourcesAreBilled()
    {
        var start = (await Now()).AddHours(-2);
        var poisoned = await AddServer(start, start.AddMinutes(61));
        var healthy = await AddServer(start, start.AddMinutes(1));
        await using var db = await fixture.Data.OpenConnectionAsync(ct);
        // This constraint exists only in the test database. It fails exactly one resource's debit.
        await db.Write($"""
            ALTER TABLE ledger_entries ADD CONSTRAINT test_poison_resource CHECK (resource_id <> '{poisoned.Id:D}'::uuid)
            """, null, ct);
        var engine = fixture.App.Services.GetRequiredService<BillingEngine>();
        try
        {
            await engine.Run(ct);
            Assert.Equal(1, await CountCharges(db, healthy.Id));
            Assert.Equal(0, await CountCharges(db, poisoned.Id));
            Assert.True(await db.One<bool>("SELECT EXISTS (SELECT 1 FROM billing_failures WHERE resource_id = @id)",
                new { poisoned.Id }, ct));
        }
        finally
        {
            await db.Write("ALTER TABLE ledger_entries DROP CONSTRAINT test_poison_resource", null, ct);
        }
        await db.Write("UPDATE billing_failures SET available_at = clock_timestamp() WHERE resource_id = @id",
            new { poisoned.Id }, ct);
        await engine.Run(ct);
        Assert.Equal(2, await CountCharges(db, poisoned.Id));
        Assert.Equal(1, await CountCharges(db, healthy.Id));
    }

    [Fact]
    public async Task StrictQueriesRolesAndConcurrentTopupsAreEnforcedAtApi()
    {
        using var owner = await Login("owner");
        using var support = await Login("support");
        using var viewer = await Login("viewer");
        var customer = (await AddServer(await Now())).Customer;
        var path = $"/api/customers/{customer}/top-ups";
        using var query = await viewer.GetAsync("/api/servers?status=running&page=1");
        Assert.Equal(HttpStatusCode.OK, query.StatusCode);
        foreach (var bad in new[] { "unknown=true", "page=1&page=2", "page=-1", "sort=unknown" })
        {
            using var invalid = await viewer.GetAsync($"/api/servers?{bad}");
            Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
            Assert.Equal("application/problem+json", invalid.Content.Headers.ContentType?.MediaType);
        }
        using var supportTopup = await Send(support, path, new { amount = 50 }, await Csrf(support), key: "request-A");
        Assert.Equal(HttpStatusCode.Forbidden, supportTopup.StatusCode);
        using var viewerCreate = await Send(viewer, "/api/customers", new { name = "No", email = "no@example.test" }, await Csrf(viewer));
        Assert.Equal(HttpStatusCode.Forbidden, viewerCreate.StatusCode);

        var csrf = await Csrf(owner);
        var replies = await Task.WhenAll(Send(owner, path, new { amount = 50 }, csrf, key: "request-A"),
            Send(owner, path, new { amount = 50 }, csrf, key: "request-A"));
        foreach (var reply in replies) reply.EnsureSuccessStatusCode();
        Assert.Equal(await replies[0].Content.ReadAsStringAsync(ct), await replies[1].Content.ReadAsStringAsync(ct));
        foreach (var reply in replies) reply.Dispose();
        using var conflict = await Send(owner, path, new { amount = 51 }, csrf, key: "request-A");
        Assert.Equal(HttpStatusCode.Conflict, conflict.StatusCode);
        using var ledger = await viewer.GetAsync($"/api/customers/{customer}/ledger", ct);
        Assert.Equal(HttpStatusCode.OK, ledger.StatusCode);
        await using var db = await fixture.Data.OpenConnectionAsync(ct);
        Assert.Equal(50, await db.One<long>("SELECT sum(amount)::bigint FROM ledger_entries WHERE customer_id = @customer", new { customer }, ct));
        var immutable = await Assert.ThrowsAsync<PostgresException>(() => db.Write(
            "UPDATE ledger_entries SET amount = amount + 1 WHERE customer_id = @customer", new { customer }, ct));
        Assert.Equal("23514", immutable.SqlState);
    }

    private Task<DateTime> Now() => fixture.App.Services.GetRequiredService<IBusinessClock>().UtcNow(ct);

    private async Task<(Guid Id, Guid Customer)> AddServer(DateTime start, DateTime? end = null)
    {
        var id = Guid.NewGuid();
        var customer = Guid.NewGuid();
        await using var db = await fixture.Data.OpenConnectionAsync(ct);
        await db.Write("""
            INSERT INTO customers (id, name, email, created_at) VALUES (@customer, 'Test customer', @email, @start);
            INSERT INTO servers (id, customer_id, name, state, desired_state, created_at, running_at, stopped_at)
            VALUES (@id, @customer, 'test-server', @state, @desired, @start, @start, @end);
            """, new { id, customer, email = $"{customer}@example.test", start, end,
            state = end is null ? "running" : "terminated", desired = end is null ? "running" : "terminated" }, ct);
        return (id, customer);
    }

    private async Task<Guid> AddIp(NpgsqlConnection db, (Guid Id, Guid Customer) server, DateTime start)
    {
        var ip = await db.One<Guid>("""
            UPDATE ip_addresses SET version = 1 WHERE id = (SELECT id FROM ip_addresses WHERE version = 0 LIMIT 1) RETURNING id
            """, null, ct);
        await db.Write("""
            INSERT INTO ip_assignments (ip_id, server_id, customer_id, version, starts_at)
            VALUES (@ip, @server, @customer, 1, @start)
            """, new { ip, server = server.Id, customer = server.Customer, start }, ct);
        return ip;
    }

    private Task<long> CountCharges(NpgsqlConnection db, Guid id) => db.One<long>(
        "SELECT count(*) FROM ledger_entries WHERE resource_id = @id", new { id }, ct);

    private async Task<HttpClient> Login(string role)
    {
        var client = fixture.App.CreateClient();
        var csrf = await Csrf(client);
        using var response = await Send(client, "/api/auth/login", new { username = role,
            password = $"Local-{char.ToUpperInvariant(role[0])}{role[1..]}-Desk-2026!" }, csrf);
        response.EnsureSuccessStatusCode();
        return client;
    }

    private async Task<string> Csrf(HttpClient client) =>
        (await client.GetFromJsonAsync<JsonElement>("/api/auth/csrf", ct)).GetProperty("token").GetString()!;

    private async Task<HttpResponseMessage> Send(HttpClient client, string path, object body, string csrf, HttpMethod? method = null, string? key = null)
    {
        using var request = new HttpRequestMessage(method ?? HttpMethod.Post, path) { Content = JsonContent.Create(body) };
        request.Headers.Add("X-CSRF-Token", csrf);
        if (key is not null) request.Headers.Add("Idempotency-Key", key);
        return await client.SendAsync(request, ct);
    }
}
