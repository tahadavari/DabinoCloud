using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Testcontainers.PostgreSql;

namespace Billing.IntegrationTests;

public sealed class PostgresFixture : IAsyncLifetime
{
    private readonly PostgreSqlContainer postgres = new PostgreSqlBuilder("postgres:17-alpine").Build();
    internal WebApplicationFactory<Program> App { get; private set; } = null!;
    internal NpgsqlDataSource Data => App.Services.GetRequiredService<NpgsqlDataSource>();

    public async Task InitializeAsync()
    {
        await postgres.StartAsync();
        App = new TestHost(postgres.GetConnectionString());
        using var client = App.CreateClient();
        using var response = await client.GetAsync("/ready");
        response.EnsureSuccessStatusCode();
    }

    public async Task DisposeAsync()
    {
        if (App is not null) await App.DisposeAsync();
        await postgres.DisposeAsync();
    }

    private sealed class TestHost(string connectionString) : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseSetting("ConnectionStrings:Billing", connectionString);
            builder.UseSetting("Infrastructure:Token", "integration-tests-only");
            builder.UseSetting("Authentication:SecureCookies", "false");
            builder.UseSetting("Demo:Enabled", "true");
            builder.UseSetting("Clock:Simulated", "true");
            builder.UseSetting("Workers:Enabled", "false");
        }
    }
}
