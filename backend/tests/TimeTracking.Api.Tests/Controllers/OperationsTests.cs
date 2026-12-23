using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using FluentAssertions;
using Microsoft.AspNetCore.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TimeTracking.Api.Data;
using TimeTracking.Api.Middleware;
using TimeTracking.Api.Models;
using TimeTracking.Api.Services;
using TimeTracking.Api.Tests.Infrastructure;

namespace TimeTracking.Api.Tests.Controllers;

public class OperatorApiFactory : TimeTrackingApiFactory
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        base.ConfigureWebHost(builder);
        builder.UseSetting("Operations:OperatorEmails", "someone@else.test, MAX.mueller@example.com;unconfirmed@t.test");
    }
}

/// <summary>Response times and usage (docs/ANALYTICS.md).</summary>
public class OperationsTests(OperatorApiFactory factory) : IClassFixture<OperatorApiFactory>
{
    private const string ResponseTimes = "/api/v1/operations/response-times";

    private async Task<HttpClient> SignedInAsync(string email)
    {
        var client = factory.CreateClient();
        await TestHelpers.AuthenticateAsync(client, email, TestHelpers.SeedPassword);
        return client;
    }

    private Task FlushAsync(DateTime? now = null) =>
        factory.Services.GetRequiredService<OperationsFlushService>().FlushAsync(now ?? DateTime.UtcNow);

    private async Task<T> DbAsync<T>(Func<TimeTrackingDbContext, Task<T>> work)
    {
        using var scope = factory.Services.CreateScope();
        return await work(scope.ServiceProvider.GetRequiredService<TimeTrackingDbContext>());
    }

    private static async Task<JsonElement> JsonAsync(HttpClient client, string url)
    {
        var res = await client.GetAsync(url);
        res.StatusCode.Should().Be(HttpStatusCode.OK, await res.Content.ReadAsStringAsync());
        return await res.Content.ReadFromJsonAsync<JsonElement>();
    }

    private static JsonElement? Endpoint(JsonElement response, string method, string route) =>
        response.GetProperty("endpoints").EnumerateArray()
            .Where(e => e.GetProperty("method").GetString() == method && e.GetProperty("route").GetString() == route)
            .Select(e => (JsonElement?)e).SingleOrDefault();

    // ── Who may see it ──

    [Fact]
    public async Task ResponseTimes_AreForConfiguredOperatorsWithAConfirmedAddress()
    {
        var max = await SignedInAsync(TestHelpers.SeedOwnerEmail);
        (await max.GetAsync(ResponseTimes)).StatusCode.Should().Be(HttpStatusCode.OK);
        (await JsonAsync(max, "/api/v1/operations/access")).GetProperty("operator").GetBoolean().Should().BeTrue();

        var admin = await SignedInAsync(TestHelpers.SeedAdminEmail);
        var refused = await admin.GetAsync(ResponseTimes);
        refused.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await refused.Content.ReadAsStringAsync()).Should().Contain("operations.operatorOnly");
        (await JsonAsync(admin, "/api/v1/operations/access")).GetProperty("operator").GetBoolean().Should().BeFalse();

        // Anybody can register a listed address; only its mailbox proves it
        var (unconfirmed, _) = await TestHelpers.CreateAuthenticatedUserAsync(factory, "unconfirmed@t.test");
        (await unconfirmed.GetAsync(ResponseTimes)).StatusCode.Should().Be(HttpStatusCode.Forbidden);

        (await factory.CreateClient().GetAsync(ResponseTimes)).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Usage_IsForTheOwnerOnly()
    {
        var url = $"/api/v1/organizations/{TestHelpers.SeedOrgSlug}/usage";
        (await (await SignedInAsync(TestHelpers.SeedOwnerEmail)).GetAsync(url)).StatusCode.Should().Be(HttpStatusCode.OK);
        (await (await SignedInAsync(TestHelpers.SeedAdminEmail)).GetAsync(url)).StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await (await SignedInAsync(TestHelpers.SeedMemberEmail)).GetAsync(url)).StatusCode.Should().Be(HttpStatusCode.Forbidden);
        var (stranger, _) = await TestHelpers.CreateAuthenticatedUserAsync(factory, "usage-stranger@t.test");
        (await stranger.GetAsync(url)).StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    [Theory]
    [InlineData(ResponseTimes + "?days=2")]
    [InlineData("/api/v1/organizations/mueller-software/usage?days=1")]
    [InlineData("/api/v1/organizations/mueller-software/usage?days=9999")]
    public async Task OtherPeriods_AreRefused(string url) =>
        (await (await SignedInAsync(TestHelpers.SeedOwnerEmail)).GetAsync(url)).StatusCode.Should().Be(HttpStatusCode.BadRequest);

    // ── Recording ──

    [Fact]
    public async Task Requests_AreCountedByRouteTemplate_NeverByPath()
    {
        var max = await SignedInAsync(TestHelpers.SeedOwnerEmail);
        const string route = "organizations/{slug}/members/{memberId}/reports/yearly";
        // Twice with a flush in between: the second one adds to the stored hour
        for (var i = 0; i < 2; i++)
        {
            await max.GetAsync($"/api/v1/organizations/mueller-software/members/{987650 + i}/reports/yearly?year=2025");
            await max.GetAsync($"/api/v1/no-such-thing/secret-{i}");
            await FlushAsync();
        }

        var data = await JsonAsync(max, ResponseTimes);
        var e = Endpoint(data, "GET", route)!.Value;
        e.GetProperty("requests").GetInt32().Should().Be(2);
        e.GetProperty("clientErrors").GetInt32().Should().Be(2);
        e.GetProperty("serverErrors").GetInt32().Should().Be(0);
        e.GetProperty("p50").GetDouble().Should().BeGreaterThan(0);
        e.GetProperty("maxMs").GetDouble().Should().BeGreaterThanOrEqualTo(e.GetProperty("p95").GetDouble());
        Endpoint(data, "*", RequestMetricsMiddleware.UnknownRoute)!.Value.GetProperty("requests").GetInt32().Should().Be(2);
        data.GetProperty("points").GetArrayLength().Should().Be(24);
        data.GetProperty("interval").GetString().Should().Be("hour");

        var stored = await DbAsync(db => db.RequestMetrics.Select(m => m.Route).ToListAsync());
        stored.Should().NotContain(r => r.Contains("mueller") || r.Contains("98765") || r.Contains("secret"));

        // Narrowed to one endpoint: the trend and total are its own, the list stays complete
        var one = await JsonAsync(max, $"{ResponseTimes}?method=GET&route={Uri.EscapeDataString(route)}");
        one.GetProperty("total").GetProperty("requests").GetInt32().Should().Be(2);
        one.GetProperty("endpoints").GetArrayLength().Should().BeGreaterThan(1);
    }

    [Fact]
    public async Task Periods_AddUpTheirHours_AndLeaveOlderOnesOut()
    {
        const string route = "test/periods";
        var now = DateTime.UtcNow;
        var hour = new DateTime(now.Year, now.Month, now.Day, now.Hour, 0, 0, DateTimeKind.Utc);
        RequestMetric Row(int hoursAgo, int fast, int slow) => new()
        {
            Hour = hour.AddHours(-hoursAgo), Method = "GET", Route = route, Requests = fast + slow, ServerErrors = slow,
            MaxMs = slow > 0 ? 2000 : 9, SqlCommands = 3 * (fast + slow), B1 = fast, B11 = slow
        };
        await DbAsync(async db =>
        {
            db.RequestMetrics.AddRange(Row(1, 90, 0), Row(2, 0, 10), Row(30, 100, 0), Row(24 * 95, 1000, 0));
            return await db.SaveChangesAsync();
        });
        var max = await SignedInAsync(TestHelpers.SeedOwnerEmail);

        var day = await JsonAsync(max, $"{ResponseTimes}?days=1&route={route}");
        var total = day.GetProperty("total");
        total.GetProperty("requests").GetInt32().Should().Be(100);
        total.GetProperty("serverErrors").GetInt32().Should().Be(10);
        total.GetProperty("sqlPerRequest").GetDouble().Should().Be(3);
        total.GetProperty("p50").GetDouble().Should().BeInRange(5, 10);
        total.GetProperty("p95").GetDouble().Should().BeInRange(1000, 2000);
        day.GetProperty("points").EnumerateArray().Select(p => p.GetProperty("requests").GetInt32()).TakeLast(3).Should().Equal(10, 90, 0);

        var quarter = await JsonAsync(max, $"{ResponseTimes}?days=90&route={route}");
        quarter.GetProperty("total").GetProperty("requests").GetInt32().Should().Be(200);
        quarter.GetProperty("points").GetArrayLength().Should().Be(90);
        quarter.GetProperty("points").EnumerateArray().Sum(p => p.GetProperty("requests").GetInt32()).Should().Be(200);
    }

    [Fact]
    public void AFailedWrite_IsPutBack_AndNothingIsLost()
    {
        var recorder = new OperationsRecorder();
        var now = new DateTime(2026, 5, 4, 10, 20, 0, DateTimeKind.Utc);
        recorder.Request("GET", "a", 200, 12, 1, now);
        recorder.ActiveMember("org", 1, now);
        recorder.Export("org", now);
        var failed = recorder.Drain();
        recorder.Drain().IsEmpty.Should().BeTrue();

        recorder.Request("GET", "a", 503, 40, 2, now);
        recorder.ActiveMember("org", 1, now);
        recorder.Export("org", now);
        recorder.Restore(failed);

        var batch = recorder.Drain();
        var metric = batch.Metrics.Should().ContainSingle().Which.Value;
        (metric.Requests, metric.ServerErrors, metric.TotalMs, metric.MaxMs, metric.SqlCommands).Should().Be((2, 1, 52d, 40d, 3L));
        metric.Buckets.Sum().Should().Be(2);
        batch.Active.Should().ContainSingle();
        batch.Exports.Should().ContainSingle().Which.Value.Should().Be(2);
    }

    [Theory]
    [InlineData("api/v{version:apiVersion}/organizations/{slug}/members/{id:int}", "organizations/{slug}/members/{id}")]
    [InlineData("api/v{version:apiVersion}/Auth/login", "Auth/login")]
    [InlineData("api/files/{*path}", "api/files/{path}")]
    [InlineData("api/x/{id?}", "api/x/{id}")]
    public void RouteTemplates_AreShortened(string template, string expected) =>
        RequestMetricsMiddleware.Normalize(template).Should().Be(expected);

    [Fact]
    public void Percentiles_StayInsideTheirClassAndBelowTheMaximum()
    {
        var buckets = new long[DurationHistogram.BucketCount];
        DurationHistogram.Percentile(buckets, 0.5, 0).Should().BeNull();
        buckets[DurationHistogram.IndexOf(7)] = 95;
        buckets[DurationHistogram.IndexOf(9000)] = 5;
        DurationHistogram.Percentile(buckets, 0.5, 9000).Should().BeInRange(5, 10);
        DurationHistogram.Percentile(buckets, 0.95, 9000).Should().BeInRange(5, 10);
        DurationHistogram.Percentile(buckets, 0.99, 9000).Should().BeInRange(5000, 9000);
        // One request: never more than it took
        var one = new long[DurationHistogram.BucketCount];
        one[DurationHistogram.IndexOf(101)] = 1;
        DurationHistogram.Percentile(one, 0.95, 101).Should().BeInRange(100, 101);
        DurationHistogram.IndexOf(5).Should().Be(0);
        DurationHistogram.IndexOf(5.01).Should().Be(1);
        DurationHistogram.IndexOf(99999).Should().Be(DurationHistogram.BucketCount - 1);
    }

    [Theory]
    [InlineData("", "a@b.de", false)]
    [InlineData("a@b.de", "", false)]
    [InlineData("a@b.de", null, false)]
    [InlineData("x@y.de, A@b.de", "a@B.de", true)]
    [InlineData("xa@b.de", "a@b.de", false)]
    public void OperatorList_MatchesWholeAddresses(string list, string? email, bool expected) =>
        new OperationsSettings { OperatorEmails = list }.IsOperator(email).Should().Be(expected);

    // ── Usage ──

    /// <summary>An organization with <paramref name="count"/> members (owner included), rows straight into the database.</summary>
    private async Task<(HttpClient Owner, string Slug, int OrgId, List<int> UserIds)> OrgAsync(string prefix, int count)
    {
        var (owner, login) = await TestHelpers.CreateAuthenticatedUserAsync(factory, $"{prefix}-owner@t.test");
        var org = await TestHelpers.CreateOrganizationAsync(owner, $"{prefix} Org", $"{prefix}-org");
        var ids = await DbAsync(async db =>
        {
            var users = Enumerable.Range(1, count - 1).Select(i => new User
            {
                Email = $"{prefix}-{i}@t.test", FirstName = "U", LastName = $"{i}", PasswordHash = "x", IsActive = true
            }).ToList();
            db.Users.AddRange(users);
            await db.SaveChangesAsync();
            db.UserOrganizations.AddRange(users.Select(u => new UserOrganization
            {
                UserId = u.Id, OrganizationId = org.Id, Role = OrganizationRole.Member, JoinedAt = DateTime.UtcNow, IsActive = true
            }));
            await db.SaveChangesAsync();
            return users.Select(u => u.Id).Prepend(login.User.Id).ToList();
        });
        return (owner, org.Slug, org.Id, ids);
    }

    [Fact]
    public async Task ActiveMembers_AreCountedOncePerDay_AndTheMarksAreDeletedAfterIt()
    {
        var (owner, slug, orgId, _) = await OrgAsync("usage-day", 6);
        var today = OrgClock.For((string?)null).Today();
        await FlushAsync();   // opens today's row
        for (var i = 0; i < 2; i++)
        {
            (await owner.GetAsync($"/api/v1/organizations/{slug}")).EnsureSuccessStatusCode();
            await FlushAsync();
        }
        // Refused: not a member, so not active either
        var (stranger, _) = await TestHelpers.CreateAuthenticatedUserAsync(factory, "usage-day-stranger@t.test");
        await stranger.GetAsync($"/api/v1/organizations/{slug}/usage");
        await FlushAsync();

        (await DbAsync(db => db.UsageMarks.CountAsync(m => m.OrganizationId == orgId))).Should().Be(1);
        (await DbAsync(db => db.UsageDays.SingleAsync(d => d.OrganizationId == orgId))).ActiveMembers.Should().BeNull("the day is still running");

        await FlushAsync(DateTime.UtcNow.AddDays(1));
        var row = await DbAsync(db => db.UsageDays.SingleAsync(d => d.OrganizationId == orgId && d.Day == today));
        (row.ActiveMembers, row.Members, row.PushMembers).Should().Be((1, 6, 0));
        (await DbAsync(db => db.UsageMarks.CountAsync(m => m.OrganizationId == orgId))).Should().Be(0);
    }

    [Fact]
    public async Task Exports_AreCountedForTheirOrganization()
    {
        var (owner, slug, orgId, ids) = await OrgAsync("usage-export", 2);
        var today = DateTime.UtcNow;
        (await owner.PutAsJsonAsync($"/api/v1/Organizations/{slug}/settings", new { memberTimeEntryVisibility = true })).EnsureSuccessStatusCode();
        (await owner.GetAsync($"/api/v1/organizations/{slug}/members/{ids[0]}/reports/yearly?year={today.Year}")).EnsureSuccessStatusCode();
        (await owner.PostAsJsonAsync("/api/v1/ExportImport/payroll", new
            { orgSlug = slug, from = $"{today:yyyy-MM-01}", to = $"{today:yyyy-MM-dd}" })).EnsureSuccessStatusCode();
        // Refused, and without an organization: not counted
        await owner.GetAsync($"/api/v1/organizations/{slug}/members/999999/reports/yearly?year={today.Year}");
        await owner.PostAsJsonAsync("/api/v1/ExportImport/export", new { type = "entries" });
        await FlushAsync();
        (await DbAsync(db => db.UsageDays.Where(d => d.OrganizationId == orgId).SumAsync(d => d.Exports))).Should().Be(2);
    }

    [Fact]
    public async Task SmallOrganizations_GetNoFigures()
    {
        var (owner, slug, _, _) = await OrgAsync("usage-small", 4);
        var usage = await JsonAsync(owner, $"/api/v1/organizations/{slug}/usage");
        usage.GetProperty("withheld").GetBoolean().Should().BeTrue();
        usage.GetProperty("days").GetArrayLength().Should().Be(0);
        usage.GetProperty("members").GetInt32().Should().Be(4);
    }

    [Fact]
    public async Task FiguresFromFewerThanFivePeople_AreWithheld_AlsoInTheTotals()
    {
        var (owner, slug, orgId, ids) = await OrgAsync("usage-few", 6);
        var clock = OrgClock.For((string?)null);
        var yesterday = clock.Today().AddDays(-1);
        await DbAsync(async db =>
        {
            void Entries(DateOnly day, int people, TimeEntrySource source)
            {
                foreach (var id in ids.Take(people))
                    db.TimeEntries.Add(new TimeEntry
                    {
                        UserId = id, OrganizationId = orgId, Source = source, IsRunning = false,
                        StartTime = clock.StartOfDayUtc(day).AddHours(8), EndTime = clock.StartOfDayUtc(day).AddHours(9)
                    });
            }
            Entries(yesterday, 5, TimeEntrySource.App);
            Entries(yesterday.AddDays(-1), 4, TimeEntrySource.Terminal);
            Entries(yesterday.AddDays(1), 6, TimeEntrySource.Manual);   // today is not over
            db.UsageDays.AddRange(
                new UsageDay { OrganizationId = orgId, Day = yesterday, Members = 6, ActiveMembers = 5, PushMembers = 4, Exports = 1 },
                new UsageDay { OrganizationId = orgId, Day = yesterday.AddDays(-1), Members = 6, ActiveMembers = 4, PushMembers = 6, Exports = 2 });
            return await db.SaveChangesAsync();
        });

        var usage = await JsonAsync(owner, $"/api/v1/organizations/{slug}/usage?days=7");
        var days = usage.GetProperty("days").EnumerateArray().ToList();
        days.Should().HaveCount(7);
        days[6].GetProperty("day").GetString().Should().Be($"{yesterday:yyyy-MM-dd}");
        days[6].GetProperty("activeMembers").GetInt32().Should().Be(5);
        days[6].GetProperty("entries").GetInt32().Should().Be(5);
        days[5].GetProperty("recorded").GetBoolean().Should().BeTrue();
        days[5].GetProperty("activeMembers").ValueKind.Should().Be(JsonValueKind.Null);
        days[5].GetProperty("entries").ValueKind.Should().Be(JsonValueKind.Null);
        days[4].GetProperty("recorded").GetBoolean().Should().BeFalse();
        usage.GetProperty("entries").GetProperty("app").GetInt32().Should().Be(5);
        usage.GetProperty("entries").GetProperty("terminal").GetInt32().Should().Be(0, "its only day is withheld");
        usage.GetProperty("entries").GetProperty("manual").GetInt32().Should().Be(0);
        usage.GetProperty("exports").GetInt32().Should().Be(3);
        usage.GetProperty("pushMembers").ValueKind.Should().Be(JsonValueKind.Null, "4 members on the latest day");
        usage.GetProperty("recordedSince").GetString().Should().Be($"{yesterday.AddDays(-1):yyyy-MM-dd}");
    }

    [Fact]
    public async Task OldFigures_AreDeleted()
    {
        var (_, _, orgId, ids) = await OrgAsync("usage-old", 2);
        var now = DateTime.UtcNow;
        var today = DateOnly.FromDateTime(now);
        await DbAsync(async db =>
        {
            db.RequestMetrics.AddRange(
                new RequestMetric { Hour = now.AddDays(-101), Method = "GET", Route = "test/old" },
                new RequestMetric { Hour = now.AddDays(-99), Method = "GET", Route = "test/old" });
            db.UsageDays.AddRange(
                new UsageDay { OrganizationId = orgId, Day = today.AddDays(-401), ActiveMembers = 1 },
                new UsageDay { OrganizationId = orgId, Day = today.AddDays(-399), ActiveMembers = 1 });
            db.UsageMarks.Add(new UsageMark { OrganizationId = orgId, Day = today.AddDays(-5), UserId = ids[0] });
            return await db.SaveChangesAsync();
        });
        await factory.Services.GetServices<Microsoft.Extensions.Hosting.IHostedService>().OfType<RefreshTokenCleanupService>().Single()
            .CleanupTokensAsync(default);
        (await DbAsync(db => db.RequestMetrics.CountAsync(m => m.Route == "test/old"))).Should().Be(1);
        (await DbAsync(db => db.UsageDays.CountAsync(d => d.OrganizationId == orgId && d.Day < today))).Should().Be(1);
        (await DbAsync(db => db.UsageMarks.CountAsync(m => m.OrganizationId == orgId))).Should().Be(0);
    }

    [Fact]
    public async Task SwitchedOff_NothingIsRecorded()
    {
        await using var off = factory.WithWebHostBuilder(b => b.UseSetting("Operations:Enabled", "false"));
        off.Services.GetService<OperationsRecorder>().Should().BeNull();
        var client = off.CreateClient();
        await TestHelpers.AuthenticateAsync(client, TestHelpers.SeedOwnerEmail, TestHelpers.SeedPassword);
        (await JsonAsync(client, ResponseTimes)).GetProperty("recording").GetBoolean().Should().BeFalse();
    }
}
