using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Billing.Api.Migrations;

public sealed class BillingDbContext(DbContextOptions<BillingDbContext> options) : DbContext(options);

[DbContext(typeof(BillingDbContext))]
[Migration("202612140001_InitialSchema")]
public sealed class InitialSchema : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        using var stream = typeof(InitialSchema).Assembly
            .GetManifestResourceStream("Billing.Api.Migrations.InitialSchema.sql")
            ?? throw new InvalidOperationException("The initial migration resource is missing.");
        using var reader = new StreamReader(stream);
        migrationBuilder.Sql(reader.ReadToEnd());
    }

    protected override void Down(MigrationBuilder migrationBuilder) => migrationBuilder.Sql("""
        DROP TABLE billing_failures, billing_hours, ip_assignments, ip_addresses, infrastructure_operations,
            servers, ledger_entries, customer_status_assignments, customers, staff_users, application_clock;
        DROP FUNCTION reject_ledger_change();
        """);
}
