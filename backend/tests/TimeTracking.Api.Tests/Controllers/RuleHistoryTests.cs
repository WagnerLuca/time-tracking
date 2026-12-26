using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using FluentAssertions;
using TimeTracking.Api.Models;
using TimeTracking.Api.Services;
using TimeTracking.Api.Tests.Infrastructure;

namespace TimeTracking.Api.Tests.Controllers;

/// <summary>The change history of the rules: every change with who/when/from/to, notices only for whom it matters.</summary>
public class RuleHistoryTests : IClassFixture<TimeTrackingApiFactory>
{
    private const int NeedsApproval = 1, Allowed = 2;
    private readonly TimeTrackingApiFactory _factory;
    public RuleHistoryTests(TimeTrackingApiFactory factory) => _factory = factory;

    private Task<(HttpClient Owner, HttpClient Member, string Slug, int OrgId, int MemberId)> SetupAsync(string prefix, object? settings = null) =>
        TestHelpers.OrgWithMemberAsync(_factory, prefix, settings ?? new { autoPauseEnabled = true }, "rules.test");

    private static async Task SettingsAsync(HttpClient admin, string slug, object settings) =>
        (await admin.PutAsJsonAsync($"/api/v1/organizations/{slug}/settings", settings)).EnsureSuccessStatusCode();

    private static async Task GroupRulesAsync(HttpClient admin, string slug, int group, object rules) =>
        (await admin.PutAsJsonAsync($"/api/v1/organizations/{slug}/groups/{group}/permissions", rules)).EnsureSuccessStatusCode();

    private static string Text(JsonElement c) =>
        $"{c.GetProperty("key").GetString()}: {c.GetProperty("oldValue").GetString() ?? "-"} > {c.GetProperty("newValue").GetString() ?? "-"}";

    private static async Task<List<JsonElement>> HistoryAsync(HttpClient client, string slug, string query = "") =>
        (await client.GetFromJsonAsync<JsonElement>($"/api/v1/organizations/{slug}/rule-changes{query}")).GetProperty("items").EnumerateArray().ToList();

    /// <summary>The changes of each open notice, newest notice first.</summary>
    private static async Task<List<List<string>>> NoticesAsync(HttpClient client) =>
        (await client.GetFromJsonAsync<JsonElement>("/api/v1/notifications?unreadOnly=true")).GetProperty("items").EnumerateArray()
            .Where(n => n.GetProperty("type").GetString() == "SettingsChanged")
            .Select(n => n.GetProperty("ruleChanges").EnumerateArray().Select(Text).ToList()).ToList();

    [Fact]
    public async Task ChangedRule_IsRecordedWithNameAndValues_AndTheMemberIsToldWhat()
    {
        var (owner, member, slug, _, _) = await SetupAsync("rh-basic");

        await SettingsAsync(owner, slug, new { absenceSelfServiceMode = NeedsApproval, autoPauseEnabled = true });   // the pause setting stays

        var change = (await HistoryAsync(member, slug)).First();
        Text(change).Should().Be("absenceSelfServiceMode: Allowed > RequiresApproval");
        change.GetProperty("changedBy").GetString().Should().Be("Test User");
        (await NoticesAsync(member)).Should().BeEquivalentTo([new[] { "absenceSelfServiceMode: Allowed > RequiresApproval" }]);
        (await NoticesAsync(owner)).Should().BeEmpty("whoever changed it knows");
    }

    [Fact]
    public async Task SavingWithoutAChange_RecordsAndSendsNothing()
    {
        var (owner, member, slug, _, _) = await SetupAsync("rh-same");
        var before = (await HistoryAsync(owner, slug)).Count;

        await SettingsAsync(owner, slug, new { autoPauseEnabled = true, editPauseMode = Allowed });

        (await HistoryAsync(owner, slug)).Should().HaveCount(before);
        (await NoticesAsync(member)).Should().BeEmpty();
    }

    [Fact]
    public async Task ChangesWithinMinutes_AreOneNotice_AndSwitchingBackTakesItAway()
    {
        var (owner, member, slug, _, _) = await SetupAsync("rh-merge");

        await SettingsAsync(owner, slug, new { editPauseMode = 0 });
        await SettingsAsync(owner, slug, new { require2fa = false, editPastEntriesMode = NeedsApproval });
        await SettingsAsync(owner, slug, new { editPauseMode = NeedsApproval });
        (await NoticesAsync(member)).Should().ContainSingle().Which.Should().BeEquivalentTo(
            "editPauseMode: Allowed > RequiresApproval", "editPastEntriesMode: Allowed > RequiresApproval");

        await SettingsAsync(owner, slug, new { editPauseMode = Allowed, editPastEntriesMode = Allowed });
        (await NoticesAsync(member)).Should().BeEmpty();
        (await HistoryAsync(member, slug, "?recent=true")).Should().BeEmpty("nothing is different in the end");
        (await HistoryAsync(member, slug)).Should().HaveCountGreaterThanOrEqualTo(5, "the history keeps every step");
    }

    [Fact]
    public async Task IrrelevantRules_AreOnlyInTheHistory_TechnicalOnesOnlyForAdmins()
    {
        var (owner, member, slug, _, _) = await SetupAsync("rh-quiet");

        await SettingsAsync(owner, slug, new { joinPolicy = 0, terminalDoubleScanSeconds = 90 });

        (await NoticesAsync(member)).Should().BeEmpty();
        (await HistoryAsync(member, slug)).Select(Text).Should().Contain("joinPolicy: RequiresApproval > Disabled")
            .And.NotContain(t => t.StartsWith("terminal"));
        (await HistoryAsync(owner, slug)).Select(Text).Should().Contain("terminalDoubleScanSeconds: 60 > 90");
        (await HistoryAsync(owner, slug, "?recent=true")).Select(Text).Should().NotContain(t => t.StartsWith("joinPolicy"));
    }

    [Fact]
    public async Task GroupRules_ReachTheGroupOnly_AndAnOverriddenOrganizationRuleDoesNot()
    {
        var (owner, inside, slug, _, insideId) = await SetupAsync("rh-group");
        var (outside, o) = await TestHelpers.CreateAuthenticatedUserAsync(_factory, "rh-group-o@rules.test");
        (await TestHelpers.AddMemberAsync(_factory, owner, slug, o)).EnsureSuccessStatusCode();
        var group = await TestHelpers.CreateGroupAsync(owner, slug, "Küche", new { }, (insideId, "Member"));

        await GroupRulesAsync(owner, slug, group, new { absenceSelfServiceMode = NeedsApproval });
        (await NoticesAsync(inside)).Should().BeEquivalentTo([new[] { "absenceSelfServiceMode: - > RequiresApproval" }]);
        (await NoticesAsync(outside)).Should().BeEmpty();
        var row = (await HistoryAsync(inside, slug)).First();
        row.GetProperty("groupName").GetString().Should().Be("Küche");
        (await HistoryAsync(outside, slug)).Should().NotContain(c => c.GetProperty("groupId").ValueKind != JsonValueKind.Null, "it is another group's rule");

        // The group's own rule still applies inside, so only the others hear of the organization's
        await SettingsAsync(owner, slug, new { absenceSelfServiceMode = 0 });
        (await NoticesAsync(outside)).Should().BeEquivalentTo([new[] { "absenceSelfServiceMode: Allowed > Disabled" }]);
        (await NoticesAsync(inside)).Should().BeEquivalentTo([new[] { "absenceSelfServiceMode: - > RequiresApproval" }]);

        // Deleting the group ends its rule; the history stays readable for admins
        (await owner.DeleteAsync($"/api/v1/organizations/{slug}/groups/{group}")).EnsureSuccessStatusCode();
        (await NoticesAsync(inside)).Should().BeEquivalentTo([new[] { "absenceSelfServiceMode: RequiresApproval > -" }], "now the organization's rule applies to them");
        (await HistoryAsync(owner, slug)).Select(Text).Should().Contain("absenceSelfServiceMode: RequiresApproval > -");
    }

    [Fact]
    public async Task ARuleOnTheParentGroup_ReachesTheSubGroup()
    {
        var (owner, member, slug, _, memberId) = await SetupAsync("rh-tree");
        var parent = await TestHelpers.CreateGroupAsync(owner, slug, "Gastro", new { });
        var child = await TestHelpers.CreateGroupAsync(owner, slug, "Service", new { }, (memberId, "Member"));

        await GroupRulesAsync(owner, slug, parent, new { editPauseMode = 0 });
        (await NoticesAsync(member)).Should().BeEmpty();

        (await owner.PutAsJsonAsync($"/api/v1/organizations/{slug}/groups/{child}", new { name = "Service", parentGroupId = parent })).EnsureSuccessStatusCode();
        (await NoticesAsync(member)).Should().BeEquivalentTo([new[] { "parentGroup: - > Gastro" }], "moving the group changed what applies");

        await GroupRulesAsync(owner, slug, parent, new { editPauseMode = NeedsApproval });
        (await NoticesAsync(member)).Single().Should().Contain("editPauseMode: Disabled > RequiresApproval");
    }

    [Fact]
    public async Task PauseRulesHolidaysAndCompanyLeave_AreRules_PastDaysNotifyNobody()
    {
        var (owner, member, slug, _, _) = await SetupAsync("rh-days");
        var today = OrgClock.For((string?)null).Today();
        var (past, next, end) = (today.AddDays(-40), today.AddDays(40), today.AddDays(44));

        (await owner.PostAsJsonAsync($"/api/v1/organizations/{slug}/holidays", new { date = past, name = "Alt" })).EnsureSuccessStatusCode();
        (await NoticesAsync(member)).Should().BeEmpty();
        (await HistoryAsync(member, slug)).Select(Text).Should().Contain($"holiday: - > {past:yyyy-MM-dd}|||Alt");

        (await owner.PostAsJsonAsync($"/api/v1/organizations/{slug}/holidays", new { date = next, name = "Betriebsfest", isHalfDay = true })).EnsureSuccessStatusCode();
        (await owner.PostAsJsonAsync($"/api/v1/organizations/{slug}/pause-rules", new { minHours = 4.5, pauseMinutes = 15 })).EnsureSuccessStatusCode();
        (await owner.PostAsJsonAsync($"/api/v1/organizations/{slug}/company-leaves", new { name = "Ferien", from = next, to = end })).EnsureSuccessStatusCode();
        (await NoticesAsync(member)).Should().ContainSingle().Which.Should().BeEquivalentTo(
            $"holiday: - > {next:yyyy-MM-dd}|half||Betriebsfest", "pauseRule: - > 4.5|15", $"companyLeave: - > {next:yyyy-MM-dd}|{end:yyyy-MM-dd}|Ferien");
    }

    [Fact]
    public async Task CoreHoursAndVisibility_AreOneValueEach()
    {
        var (owner, member, slug, _, _) = await SetupAsync("rh-values");

        await SettingsAsync(owner, slug, new { coreHoursStart = "10:00", coreHoursToleranceMinutes = 10 });
        (await NoticesAsync(member)).Should().BeEmpty("the core hours are off");

        await SettingsAsync(owner, slug, new { coreHoursEnabled = true, visibility = TestHelpers.Matrix(("Vacation", true, false)) });
        (await NoticesAsync(member)).Single().Should().Contain("coreHours: Off > 10:00-15:00")
            .And.Contain("visibilityInGroups: +Member,+Email,+Groups,+AbsenceNotes,+Appointments > +Member,+Email,+Groups,+Vacation,+AbsenceNotes,+Appointments");
    }

    [Fact]
    public async Task History_IsPagedNewestFirst_ReadOnlyAndClosedToStrangers()
    {
        var (owner, _, slug, _, _) = await SetupAsync("rh-page");
        for (var i = 1; i <= 5; i++) await SettingsAsync(owner, slug, new { terminalDoubleScanSeconds = 100 + i });

        var first = await owner.GetFromJsonAsync<JsonElement>($"/api/v1/organizations/{slug}/rule-changes?limit=2");
        first.GetProperty("hasMore").GetBoolean().Should().BeTrue();
        var items = first.GetProperty("items").EnumerateArray().ToList();
        items.Select(Text).Should().Equal("terminalDoubleScanSeconds: 104 > 105", "terminalDoubleScanSeconds: 103 > 104");
        var next = await HistoryAsync(owner, slug, $"?limit=1&before={items[1].GetProperty("id").GetInt32()}");
        next.Select(Text).Should().Equal("terminalDoubleScanSeconds: 102 > 103");

        (await owner.DeleteAsync($"/api/v1/organizations/{slug}/rule-changes/{items[0].GetProperty("id").GetInt32()}")).IsSuccessStatusCode.Should().BeFalse();
        var (stranger, _) = await TestHelpers.CreateAuthenticatedUserAsync(_factory, "rh-page-x@rules.test");
        (await stranger.GetAsync($"/api/v1/organizations/{slug}/rule-changes")).StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    private static RuleChange R(int id, string key, string? old, string? now) => new() { Id = id, Key = key, OldValue = old, NewValue = now };

    [Fact]
    public void Net_JoinsChains_ButKeepsSeveralNewHolidaysApart()
    {
        var net = RuleHistory.Net([
            R(1, "holiday", null, "a"), R(2, "holiday", null, "b"), R(3, "holiday", "a", null), R(4, "holiday", "b", "c"),
            R(5, "editPauseMode", null, "Allowed"), R(6, "editPauseMode", "Allowed", "Disabled")]);
        net.Select(n => (n.Last.Key, n.Old, n.Last.NewValue)).Should().Equal(("holiday", null, "c"), ("editPauseMode", null, "Disabled"));
    }

    [Fact]
    public void PushText_NamesWhoChangedTheRules()
    {
        var m = PushTexts.From(new Notification { UserId = 1, Title = "T", Type = "SettingsChanged", Message = "Anna Schmidt changed the rules of \"Acme\"." });
        m.BodyDe.Should().Be("Anna Schmidt hat die Regeln deiner Organisation geändert.");
        m.BodyEn.Should().Be("Anna Schmidt changed the rules of your organization.");
    }
}
