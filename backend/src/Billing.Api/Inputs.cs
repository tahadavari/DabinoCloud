using System.Globalization;

namespace Billing.Api;

internal readonly record struct ListInput(string? Search, int Page, int Limit, string Sort, string Direction)
{
    public int Offset => checked((Page - 1) * Limit);
}

internal static class Inputs
{
    public static void CheckQuery(IQueryCollection query, params string[] allowed)
    {
        foreach (var parameter in query)
        {
            if (!allowed.Contains(parameter.Key, StringComparer.Ordinal) || parameter.Value.Count != 1)
                throw RequestProblem.Bad($"Unknown or duplicate query parameter: {parameter.Key}.");
        }
    }

    public static string? Optional(this IQueryCollection query, string name) =>
        query.TryGetValue(name, out var value) ? value.ToString() : null;

    public static ListInput List(IQueryCollection query, IReadOnlyDictionary<string, string> sorts,
        params string[] extra)
    {
        CheckQuery(query, ["q", "page", "limit", "sort", "direction", .. extra]);
        var search = query.Optional("q")?.Trim();
        if (search?.Length > 120) throw RequestProblem.Bad("Search is limited to 120 characters.");
        var sort = query.Optional("sort") ?? "createdAt";
        if (!sorts.TryGetValue(sort, out var column)) throw RequestProblem.Bad("Unknown sort field.");
        var direction = query.Optional("direction") ?? "desc";
        if (direction is not ("asc" or "desc")) throw RequestProblem.Bad("Direction must be asc or desc.");
        return new ListInput(search, Integer(query.Optional("page"), 1, 10000),
            Integer(query.Optional("limit"), 25, 100), column, direction);
    }

    private static int Integer(string? text, int fallback, int maximum)
    {
        if (text is null) return fallback;
        if (!int.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out var result)
            || result < 1 || result > maximum)
            throw RequestProblem.Bad($"Pagination value must be between 1 and {maximum}.");
        return result;
    }

    public static Guid? OptionalId(string? value)
    {
        if (value is null) return null;
        if (!Guid.TryParse(value, out var id) || id == Guid.Empty) throw RequestProblem.Bad("Invalid identifier.");
        return id;
    }

    public static string Text(string? value, int max, string name)
    {
        var text = value?.Trim();
        if (string.IsNullOrEmpty(text) || text.Length > max || text.Any(char.IsControl))
            throw RequestProblem.Bad($"{name} must contain between 1 and {max} printable characters.");
        return text;
    }

    public static string Idempotency(HttpContext context)
    {
        var header = context.Request.Headers["Idempotency-Key"];
        if (header.Count != 1) throw RequestProblem.Bad("One Idempotency-Key header is required.");
        var key = Text(header[0], 120, "Idempotency-Key");
        if (key.Any(ch => !char.IsAsciiLetterOrDigit(ch) && ch is not ('-' or '_' or '.')))
            throw RequestProblem.Bad("Idempotency-Key must contain letters, numbers, dots, underscores, or hyphens.");
        return key;
    }
}
