using Billing.Api;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.WebUtilities;

namespace Billing.IntegrationTests;

public sealed class InputTests
{
    [Fact]
    public void PaginationProducesBoundedOffsetAndMappedSort()
    {
        var input = Inputs.List(new QueryCollection(QueryHelpers.ParseQuery("?page=2&limit=20&sort=name&direction=asc")),
            new Dictionary<string, string> { ["name"] = "s.name" });
        Assert.Equal(20, input.Offset);
        Assert.Equal("s.name", input.Sort);
        Assert.Equal("asc", input.Direction);
    }

    [Theory]
    [InlineData("?page=1&page=2")]
    [InlineData("?page=9999999999999")]
    [InlineData("?limit=101")]
    [InlineData("?direction=sideways")]
    [InlineData("?unknown=1")]
    public void RejectsInvalidListParameters(string query)
    {
        var failure = Assert.Throws<RequestProblem>(() => Inputs.List(new QueryCollection(QueryHelpers.ParseQuery(query)),
            new Dictionary<string, string> { ["createdAt"] = "s.created_at" }));
        Assert.Equal(400, failure.Status);
    }
}
