using Npgsql;

namespace Billing.Api;

internal interface IBusinessClock
{
    Task<DateTime> UtcNow(CancellationToken cancellationToken);
}

internal sealed class BusinessClock(NpgsqlDataSource dataSource, TimeProvider time, IConfiguration configuration)
    : IBusinessClock
{
    public bool IsSimulated => configuration.GetValue<bool>("Clock:Simulated");
    public bool ControlsEnabled => configuration.GetValue<bool>("Demo:Enabled");

    public async Task Initialize(CancellationToken ct)
    {
        if (!IsSimulated) return;
        await using var db = await dataSource.OpenConnectionAsync(ct);
        await db.Write("INSERT INTO application_clock (simulated_at) VALUES (@now) ON CONFLICT DO NOTHING",
            new { now = time.GetUtcNow().UtcDateTime }, ct);
    }

    public async Task<DateTime> UtcNow(CancellationToken ct)
    {
        if (!IsSimulated) return time.GetUtcNow().UtcDateTime;
        await using var db = await dataSource.OpenConnectionAsync(ct);
        return await db.One<DateTime>("SELECT simulated_at FROM application_clock WHERE singleton", null, ct);
    }

    public async Task<DateTime> UtcNow(NpgsqlConnection db, NpgsqlTransaction transaction, CancellationToken ct) =>
        IsSimulated
            ? await db.One<DateTime>("SELECT simulated_at FROM application_clock WHERE singleton", null, ct, transaction)
            : time.GetUtcNow().UtcDateTime;

    public async Task<DateTime> Advance(int minutes, CancellationToken ct)
    {
        if (!IsSimulated || !ControlsEnabled) throw RequestProblem.Missing("Clock mutation is disabled.");
        if (minutes is < 1 or > 525600) throw RequestProblem.Bad("Minutes must be between 1 and 525600.");
        await using var db = await dataSource.OpenConnectionAsync(ct);
        return await db.One<DateTime>("""
            UPDATE application_clock SET simulated_at = simulated_at + make_interval(mins => @minutes)
            WHERE singleton RETURNING simulated_at
            """, new { minutes }, ct);
    }
}
