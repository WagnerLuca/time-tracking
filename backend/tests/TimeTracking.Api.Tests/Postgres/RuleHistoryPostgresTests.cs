using System.Net.Http.Json;
using System.Text.Json;
using FluentAssertions;
using TimeTracking.Api.Tests.Infrastructure;

namespace TimeTracking.Api.Tests.Postgres;

/// <summary>The rule history on the real database: the id array of a notice, and reading under row-level security.</summary>
[Collection(PostgresCollection.Name)]
public class RuleHistoryPostgresTests(PostgresApiFactory factory)
{
    [Fact]
    public async Task ChangesAreRecorded_MergedIntoOneNotice_AndReadable()
    {
        var (owner, member, slug, _, _) = await TestHelpers.OrgWithMemberAsync(factory, "rhpg", new { autoPauseEnabled = true }, "pg.test");
        (await owner.PutAsJsonAsync($"/api/v1/organizations/{slug}/settings", new { absenceSelfServiceMode = 1 })).EnsureSuccessStatusCode();
        (await owner.PutAsJsonAsync($"/api/v1/organizations/{slug}/settings", new { editPauseMode = 1 })).EnsureSuccessStatusCode();

        var notices = (await member.GetFromJsonAsync<JsonElement>("/api/v1/notifications?unreadOnly=true")).GetProperty("items").EnumerateArray()
            .Where(n => n.GetProperty("type").GetString() == "SettingsChanged").ToList();
        notices.Should().ContainSingle().Which.GetProperty("ruleChanges").GetArrayLength().Should().Be(2);

        foreach (var query in new[] { "", "?recent=true" })
            (await member.GetFromJsonAsync<JsonElement>($"/api/v1/organizations/{slug}/rule-changes{query}")).GetProperty("items").EnumerateArray()
                .Select(c => c.GetProperty("key").GetString()).Take(2).Should().Equal("editPauseMode", "absenceSelfServiceMode");
    }
}
