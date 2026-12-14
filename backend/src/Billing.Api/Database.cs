using System.Data;
using Dapper;
using Npgsql;

namespace Billing.Api;

internal static class Database
{
    public static Task<int> Write(this NpgsqlConnection connection, string sql, object? parameters,
        CancellationToken cancellationToken, IDbTransaction? transaction = null) =>
        connection.ExecuteAsync(new CommandDefinition(sql, parameters, transaction, cancellationToken: cancellationToken));

    public static Task<T?> One<T>(this NpgsqlConnection connection, string sql, object? parameters,
        CancellationToken cancellationToken, IDbTransaction? transaction = null) =>
        connection.QuerySingleOrDefaultAsync<T>(new CommandDefinition(sql, parameters, transaction,
            cancellationToken: cancellationToken));

    public static Task<IEnumerable<T>> Many<T>(this NpgsqlConnection connection, string sql, object? parameters,
        CancellationToken cancellationToken, IDbTransaction? transaction = null) =>
        connection.QueryAsync<T>(new CommandDefinition(sql, parameters, transaction, cancellationToken: cancellationToken));
}

internal sealed class RequestProblem(int status, string detail) : Exception(detail)
{
    public int Status { get; } = status;

    public static RequestProblem Bad(string detail) => new(400, detail);
    public static RequestProblem Missing(string detail) => new(404, detail);
    public static RequestProblem Conflict(string detail) => new(409, detail);
}
