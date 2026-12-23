using System.Linq.Expressions;
using Microsoft.EntityFrameworkCore;
using TimeTracking.Api.Data;
using TimeTracking.Api.Models;
using TimeTracking.Api.Models.Dtos;

namespace TimeTracking.Api.Services;

/// <summary>Reads the recorded response times (operators) and usage counts (organization owners); see <c>docs/ANALYTICS.md</c>.</summary>
public class OperationsService(TimeTrackingDbContext context, OperationsSettings settings)
{
    /// <summary>A figure from fewer people than this could point at one of them, so it is not shown.</summary>
    public const int MinimumPeople = 5;

    private static readonly int[] Periods = [1, 7, 30, 90];

    /// <summary>Checked on every request, so a change of address or configuration applies at once. An unconfirmed address proves nothing.</summary>
    public async Task<bool> IsOperatorAsync(int userId)
    {
        if (string.IsNullOrWhiteSpace(settings.OperatorEmails)) return false;
        var email = await context.Users.AsNoTracking()
            .Where(u => u.Id == userId && u.IsActive && u.EmailConfirmed).Select(u => u.Email).FirstOrDefaultAsync();
        return settings.IsOperator(email);
    }

    // ── Response times ──

    private sealed class Sums
    {
        public long Requests, ClientErrors, ServerErrors, Sql;
        public double Max;
        public readonly long[] Buckets = new long[DurationHistogram.BucketCount];

        public Sums Add(MetricSums m)
        {
            Requests += m.Requests;
            ClientErrors += m.ClientErrors;
            ServerErrors += m.ServerErrors;
            Sql += m.Sql;
            Max = Math.Max(Max, m.Max);
            long[] b = [m.B0, m.B1, m.B2, m.B3, m.B4, m.B5, m.B6, m.B7, m.B8, m.B9, m.B10, m.B11, m.B12, m.B13];
            for (var i = 0; i < b.Length; i++) Buckets[i] += b[i];
            return this;
        }

        public T Fill<T>(T empty) where T : ResponseTimeFigures => Requests == 0 ? empty : empty with
        {
            Requests = Requests,
            ClientErrors = ClientErrors,
            ServerErrors = ServerErrors,
            P50 = Round(DurationHistogram.Percentile(Buckets, 0.50, Max)),
            P95 = Round(DurationHistogram.Percentile(Buckets, 0.95, Max)),
            MaxMs = Round(Max),
            SqlPerRequest = Math.Round((double)Sql / Requests, 1)
        };

        private static double? Round(double? ms) => ms is { } v ? Math.Round(v, 1) : null;
    }

    private sealed class MetricSums
    {
        public DateTime Hour { get; init; }
        public string Method { get; init; } = "";
        public string Route { get; init; } = "";
        public long Requests { get; init; }
        public long ClientErrors { get; init; }
        public long ServerErrors { get; init; }
        public long Sql { get; init; }
        public double Max { get; init; }
        public long B0 { get; init; }
        public long B1 { get; init; }
        public long B2 { get; init; }
        public long B3 { get; init; }
        public long B4 { get; init; }
        public long B5 { get; init; }
        public long B6 { get; init; }
        public long B7 { get; init; }
        public long B8 { get; init; }
        public long B9 { get; init; }
        public long B10 { get; init; }
        public long B11 { get; init; }
        public long B12 { get; init; }
        public long B13 { get; init; }
    }

    private sealed record MetricKey
    {
        public DateTime Hour { get; init; }
        public string Method { get; init; } = "";
        public string Route { get; init; } = "";
    }

    /// <summary>Summed by the database, so a quarter costs one row per hour or endpoint rather than all of them.</summary>
    private static Task<List<MetricSums>> SumAsync(IQueryable<RequestMetric> rows, Expression<Func<RequestMetric, MetricKey>> key) =>
        rows.GroupBy(key).Select(g => new MetricSums
        {
            Hour = g.Key.Hour, Method = g.Key.Method, Route = g.Key.Route,
            Requests = g.Sum(m => (long)m.Requests), ClientErrors = g.Sum(m => (long)m.ClientErrors), ServerErrors = g.Sum(m => (long)m.ServerErrors),
            Sql = g.Sum(m => m.SqlCommands), Max = g.Max(m => m.MaxMs),
            B0 = g.Sum(m => (long)m.B0), B1 = g.Sum(m => (long)m.B1), B2 = g.Sum(m => (long)m.B2), B3 = g.Sum(m => (long)m.B3),
            B4 = g.Sum(m => (long)m.B4), B5 = g.Sum(m => (long)m.B5), B6 = g.Sum(m => (long)m.B6), B7 = g.Sum(m => (long)m.B7),
            B8 = g.Sum(m => (long)m.B8), B9 = g.Sum(m => (long)m.B9), B10 = g.Sum(m => (long)m.B10), B11 = g.Sum(m => (long)m.B11),
            B12 = g.Sum(m => (long)m.B12), B13 = g.Sum(m => (long)m.B13)
        }).ToListAsync();

    /// <summary>The last 24 hours by hour (<paramref name="days"/> = 1), or the last 7, 30 or 90 days by day.</summary>
    public async Task<ServiceResult<ResponseTimesResponse>> GetResponseTimesAsync(int days, string? method, string? route, DateTime? nowUtc = null)
    {
        if (!Periods.Contains(days)) return ServiceResult.BadRequest<ResponseTimesResponse>("The period must be 1, 7, 30 or 90 days.");
        var now = nowUtc ?? DateTime.UtcNow;
        var clock = OrgClock.For(OrgClock.DefaultTimeZone);
        var hourly = days == 1;
        var thisHour = new DateTime(now.Year, now.Month, now.Day, now.Hour, 0, 0, DateTimeKind.Utc);
        var starts = hourly
            ? Enumerable.Range(0, 24).Select(i => thisHour.AddHours(i - 23)).ToList()
            : Enumerable.Range(0, days).Select(i => clock.StartOfDayUtc(clock.Today(now).AddDays(i - days + 1))).ToList();

        var from = starts[0];
        var rows = context.RequestMetrics.AsNoTracking().Where(m => m.Hour >= from);
        var endpoints = await SumAsync(rows, m => new MetricKey { Hour = from, Method = m.Method, Route = m.Route });
        if (!string.IsNullOrEmpty(method)) rows = rows.Where(m => m.Method == method);
        if (!string.IsNullOrEmpty(route)) rows = rows.Where(m => m.Route == route);
        var hours = await SumAsync(rows, m => new MetricKey { Hour = m.Hour, Method = "", Route = "" });

        var byStart = hours.GroupBy(h => hourly ? h.Hour : clock.StartOfDayUtc(clock.LocalDate(h.Hour)))
            .ToDictionary(g => g.Key, g => g.Aggregate(new Sums(), (s, h) => s.Add(h)));
        return ServiceResult.Ok(new ResponseTimesResponse
        {
            From = from,
            Interval = hourly ? "hour" : "day",
            Recording = settings.Enabled,
            SqlCounted = context.Database.IsRelational(),
            Total = hours.Aggregate(new Sums(), (s, h) => s.Add(h)).Fill(new ResponseTimeFigures()),
            Points = starts.Select(s => (byStart.GetValueOrDefault(s) ?? new Sums()).Fill(new ResponseTimePoint { Start = s })).ToList(),
            Endpoints = endpoints.Select(e => new Sums().Add(e).Fill(new EndpointResponseTimes { Method = e.Method, Route = e.Route }))
                .OrderByDescending(e => e.P95).ThenBy(e => e.Route, StringComparer.Ordinal).ThenBy(e => e.Method, StringComparer.Ordinal).ToList()
        });
    }

    // ── Usage of one organization ──

    /// <summary>The last 7, 30 or 90 completed days.</summary>
    public async Task<ServiceResult<OrganizationUsageResponse>> GetUsageAsync(string slug, int days, DateTime? nowUtc = null)
    {
        if (days == 1 || !Periods.Contains(days)) return ServiceResult.BadRequest<OrganizationUsageResponse>("The period must be 7, 30 or 90 days.");
        var org = await context.FindOrgBySlugAsync(slug);
        if (org == null) return ServiceResult.NotFound<OrganizationUsageResponse>("Organization not found");

        var clock = OrgClock.For(org);
        var to = clock.Today(nowUtc).AddDays(-1);
        var from = to.AddDays(1 - days);
        var members = await context.UserOrganizations.CountAsync(uo => uo.OrganizationId == org.Id);
        var response = new OrganizationUsageResponse { From = from, To = to, Members = members, MinimumPeople = MinimumPeople };
        if (members < MinimumPeople) return ServiceResult.Ok(response with { Withheld = true });

        var (startUtc, endUtc) = clock.DayRangeUtc(from, to);
        var completed = context.UsageDays.AsNoTracking().Where(d => d.OrganizationId == org.Id && d.ActiveMembers != null);
        var since = await completed.MinAsync(d => (DateOnly?)d.Day);
        var usage = await completed.Where(d => d.Day >= from && d.Day <= to).ToDictionaryAsync(d => d.Day);
        var entries = (await context.TimeEntries.AsNoTracking()
                .Where(e => e.OrganizationId == org.Id && e.StartTime >= startUtc && e.StartTime < endUtc)
                .Select(e => new { e.StartTime, e.UserId, e.Source }).ToListAsync())
            .GroupBy(e => clock.LocalDate(e.StartTime))
            // Days from too few people are left out of every figure, also the totals: they could be worked out from those
            .Where(g => g.Select(e => e.UserId).Distinct().Count() >= MinimumPeople)
            .ToDictionary(g => g.Key, g => g.ToList());
        var shown = entries.Values.SelectMany(e => e).ToLookup(e => e.Source);
        var scans = await context.TerminalPunches.AsNoTracking()
            .Where(p => p.OrganizationId == org.Id && p.ScannedAt >= startUtc && p.ScannedAt < endUtc)
            .GroupBy(p => p.Result).Select(g => new { g.Key, Count = g.Count() }).ToDictionaryAsync(g => g.Key, g => g.Count);
        int Scans(params PunchResult[] results) => results.Sum(r => scans.GetValueOrDefault(r));

        return ServiceResult.Ok(response with
        {
            RecordedSince = since,
            Days = Enumerable.Range(0, days).Select(i => from.AddDays(i)).Select(day => new UsageDayResponse
            {
                Day = day,
                Recorded = usage.ContainsKey(day),
                ActiveMembers = Shown(usage.GetValueOrDefault(day)?.ActiveMembers),
                Entries = entries.TryGetValue(day, out var ofDay) ? ofDay.Count : null
            }).ToList(),
            Entries = new UsageEntrySources
            {
                App = shown[TimeEntrySource.App].Count(),
                Terminal = shown[TimeEntrySource.Terminal].Count(),
                Manual = shown[TimeEntrySource.Manual].Count(),
                Import = shown[TimeEntrySource.Import].Count(),
                Admin = shown[TimeEntrySource.Admin].Count()
            },
            Exports = usage.Values.Sum(d => d.Exports),
            Requests = await context.OrgRequests.CountAsync(r => r.OrganizationId == org.Id && r.CreatedAt >= startUtc && r.CreatedAt < endUtc),
            TerminalScans = new UsageTerminalScans
            {
                Accepted = Scans(PunchResult.Started, PunchResult.Stopped, PunchResult.ClosedFailure),
                Repeated = Scans(PunchResult.Repeated),
                Refused = Scans(PunchResult.UnknownCard, PunchResult.Blocked, PunchResult.Rejected)
            },
            PushMembers = Shown(usage.Values.MaxBy(d => d.Day)?.PushMembers)
        });
    }

    private static int? Shown(int? people) => people >= MinimumPeople ? people : null;
}
