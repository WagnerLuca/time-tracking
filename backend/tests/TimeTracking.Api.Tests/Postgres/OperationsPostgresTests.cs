using System.Net.Http.Json;
using System.Text.Json;
using FluentAssertions;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using TimeTracking.Api.Services;
using TimeTracking.Api.Tests.Infrastructure;

namespace TimeTracking.Api.Tests.Postgres;

/// <summary>Response times and usage on real Postgres: SQL counting, parallel writers, row-level security, summing in the database.</summary>
[Collection(PostgresCollection.Name)]
public class OperationsPostgresTests(PostgresApiFactory factory)
{
    private async Task<long> ScalarAsync(string sql, int? asUser = null)
    {
        await using var conn = new NpgsqlConnection(factory.AppConnectionString);
        await conn.OpenAsync();
        await using (var cmd = conn.CreateCommand())
        {
            cmd.CommandText = "SELECT set_config('app.user_id', @u, false), set_config('app.bypass_rls', @b, false)";
            cmd.Parameters.AddWithValue("u", asUser?.ToString() ?? "");
            cmd.Parameters.AddWithValue("b", asUser == null ? "on" : "off");
            await cmd.ExecuteNonQueryAsync();
        }
        await using var query = conn.CreateCommand();
        query.CommandText = sql;
        return Convert.ToInt64(await query.ExecuteScalarAsync());
    }

    [Fact]
    public async Task RequestsAndActiveMembers_AreWritten_AndNoRequestCanReadTheMarks()
    {
        var org = await TestHelpers.OrgWithMemberAsync(factory, "pg-ops", new { }, "pg.test");
        var flush = factory.Services.GetRequiredService<OperationsFlushService>();
        await flush.FlushAsync(DateTime.UtcNow);
        (await org.Member.GetAsync($"/api/v1/organizations/{org.Slug}")).EnsureSuccessStatusCode();
        (await org.Owner.GetAsync($"/api/v1/organizations/{org.Slug}")).EnsureSuccessStatusCode();
        await flush.FlushAsync(DateTime.UtcNow);

        (await ScalarAsync("SELECT sum(\"SqlCommands\") FROM \"RequestMetrics\" WHERE \"Route\" = 'Organizations/{slug}' AND \"Method\" = 'GET'"))
            .Should().BeGreaterThan(1);
        var marks = $"SELECT count(*) FROM \"UsageMarks\" WHERE \"OrganizationId\" = {org.OrgId}";
        (await ScalarAsync(marks)).Should().Be(2);
        (await ScalarAsync(marks, org.MemberId)).Should().Be(0);

        await flush.FlushAsync(DateTime.UtcNow.AddDays(1));
        (await ScalarAsync($"SELECT max(\"ActiveMembers\") FROM \"UsageDays\" WHERE \"OrganizationId\" = {org.OrgId}")).Should().Be(2);
        (await ScalarAsync(marks)).Should().Be(0);
    }

    [Fact]
    public async Task TwoInstances_WritingTheSameHour_LoseNothing()
    {
        var services = Enumerable.Range(0, 2).Select(_ =>
        {
            var recorder = new OperationsRecorder();
            return (recorder, flush: ActivatorUtilities.CreateInstance<OperationsFlushService>(factory.Services, recorder));
        }).ToList();
        var now = new DateTime(2026, 1, 5, 10, 0, 0, DateTimeKind.Utc);
        for (var round = 0; round < 10; round++)
        {
            foreach (var (recorder, _) in services) recorder.Request("GET", "test/parallel", 200, 30, 2, now);
            await Task.WhenAll(services.Select(s => s.flush.FlushAsync(now, checkDays: false)));
        }
        (await ScalarAsync("SELECT count(*) FROM \"RequestMetrics\" WHERE \"Route\" = 'test/parallel'")).Should().Be(1);
        (await ScalarAsync("SELECT sum(\"Requests\" + \"B3\" + \"SqlCommands\") FROM \"RequestMetrics\" WHERE \"Route\" = 'test/parallel'"))
            .Should().Be(20 + 20 + 40);
    }

    [Fact]
    public async Task BothPages_ReadFromPostgres()
    {
        await using var app = factory.WithWebHostBuilder(b => b.UseSetting("Operations:OperatorEmails", TestHelpers.SeedOwnerEmail));
        var max = app.CreateClient();
        await TestHelpers.AuthenticateAsync(max, TestHelpers.SeedOwnerEmail, TestHelpers.SeedPassword);
        await app.Services.GetRequiredService<OperationsFlushService>().FlushAsync(DateTime.UtcNow);

        foreach (var days in new[] { 1, 7, 90 })
        {
            var times = await max.GetFromJsonAsync<JsonElement>($"/api/v1/operations/response-times?days={days}");
            times.GetProperty("sqlCounted").GetBoolean().Should().BeTrue();
            times.GetProperty("total").GetProperty("requests").GetInt64().Should().BeGreaterThan(0);
            times.GetProperty("points").EnumerateArray().Sum(p => p.GetProperty("requests").GetInt64())
                .Should().Be(times.GetProperty("total").GetProperty("requests").GetInt64());
        }
        // The owner reads everybody's entries of the demo organization under row-level security
        var usage = await max.GetFromJsonAsync<JsonElement>($"/api/v1/organizations/{TestHelpers.SeedOrgSlug}/usage?days=90");
        usage.GetProperty("withheld").GetBoolean().Should().BeFalse();
        usage.GetProperty("days").GetArrayLength().Should().Be(90);
        usage.GetProperty("entries").GetProperty("app").GetInt32().Should().BeGreaterThan(0);
    }
}
