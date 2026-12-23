using Microsoft.EntityFrameworkCore;
using TimeTracking.Api.Data;
using TimeTracking.Api.Models;

namespace TimeTracking.Api.Services;

/// <summary>
/// Writes what <see cref="OperationsRecorder"/> collected once a minute (and when the app stops), and completes the
/// usage days that have ended. System work outside any request (RLS bypass).
/// </summary>
public class OperationsFlushService(IServiceScopeFactory scopeFactory, OperationsRecorder recorder, ILogger<OperationsFlushService> logger)
    : BackgroundService
{
    /// <summary>Hourly rows are kept this long (a quarter plus slack), see <see cref="RefreshTokenCleanupService"/>.</summary>
    public const int MetricRetentionDays = 100;
    /// <summary>Usage days are kept a good year.</summary>
    public const int UsageRetentionDays = 400;

    // Serialises instances of the app on one database, so adding to a row never loses another's count
    private const long LockKey = 0x74745F6F7073;   // "tt_ops"

    private static readonly TimeSpan Interval = TimeSpan.FromMinutes(1);
    private readonly SemaphoreSlim _running = new(1, 1);
    private DateTime _daysChecked;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            await Task.Delay(Interval, stoppingToken);
            await TryFlushAsync(stoppingToken);
        }
    }

    public override async Task StopAsync(CancellationToken cancellationToken)
    {
        await base.StopAsync(cancellationToken);
        await TryFlushAsync(cancellationToken);   // the last minute
    }

    private async Task TryFlushAsync(CancellationToken ct)
    {
        try
        {
            // Every UTC offset is a multiple of 15 minutes, so that is how often a day can end somewhere
            var now = DateTime.UtcNow;
            var checkDays = now - _daysChecked >= TimeSpan.FromMinutes(15) || now.Minute % 15 == 0;
            await FlushAsync(now, checkDays, ct);
            if (checkDays) _daysChecked = now;
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogError(ex, "Could not write the response times and usage counts; trying again with the next flush.");
        }
    }

    /// <summary>One pass; public so tests can run it at a time of their choice.</summary>
    public async Task FlushAsync(DateTime nowUtc, bool checkDays = true, CancellationToken ct = default)
    {
        await _running.WaitAsync(ct);
        try
        {
            var batch = recorder.Drain();
            if (batch.IsEmpty && !checkDays) return;
            try
            {
                using var scope = scopeFactory.CreateScope();
                var db = scope.ServiceProvider.GetRequiredService<TimeTrackingDbContext>();
                await using var tx = db.Database.IsRelational() ? await db.Database.BeginTransactionAsync(ct) : null;
                if (tx != null) await db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock({LockKey})", ct);

                await StageMetricsAsync(db, batch, ct);
                await StageUsageAsync(db, batch, ct);
                await db.SaveChangesAsync(ct);
                if (checkDays) await CompleteDaysAsync(db, nowUtc, ct);
                if (tx != null) await tx.CommitAsync(ct);
            }
            catch
            {
                recorder.Restore(batch);
                throw;
            }
        }
        finally
        {
            _running.Release();
        }
    }

    private static async Task StageMetricsAsync(TimeTrackingDbContext db, OperationsRecorder.Batch batch, CancellationToken ct)
    {
        if (batch.Metrics.Count == 0) return;
        var hours = batch.Metrics.Keys.Select(k => k.Hour).Distinct().ToList();
        var rows = (await db.RequestMetrics.Where(m => hours.Contains(m.Hour)).ToListAsync(ct))
            .ToDictionary(m => (m.Hour, m.Method, m.Route));
        foreach (var (key, metric) in batch.Metrics)
        {
            if (!rows.TryGetValue(key, out var row))
                db.RequestMetrics.Add(row = new RequestMetric { Hour = key.Hour, Method = key.Method, Route = key.Route });
            row.Requests += metric.Requests;
            row.ClientErrors += metric.ClientErrors;
            row.ServerErrors += metric.ServerErrors;
            row.TotalMs += metric.TotalMs;
            row.MaxMs = Math.Max(row.MaxMs, metric.MaxMs);
            row.SqlCommands += metric.SqlCommands;
            var b = metric.Buckets;
            row.B0 += b[0]; row.B1 += b[1]; row.B2 += b[2]; row.B3 += b[3]; row.B4 += b[4]; row.B5 += b[5]; row.B6 += b[6];
            row.B7 += b[7]; row.B8 += b[8]; row.B9 += b[9]; row.B10 += b[10]; row.B11 += b[11]; row.B12 += b[12]; row.B13 += b[13];
        }
    }

    private static async Task StageUsageAsync(TimeTrackingDbContext db, OperationsRecorder.Batch batch, CancellationToken ct)
    {
        if (batch.Active.Count == 0 && batch.Exports.Count == 0) return;
        var slugs = batch.Active.Select(a => a.Slug).Concat(batch.Exports.Keys.Select(k => k.Slug)).Distinct().ToList();
        var orgs = (await db.Organizations.AsNoTracking().Where(o => slugs.Contains(o.Slug))
                .Select(o => new { o.Id, o.Slug, o.TimeZone }).ToListAsync(ct))
            .ToDictionary(o => o.Slug, o => (o.Id, Clock: OrgClock.For(o.TimeZone)));
        var orgIds = orgs.Values.Select(o => o.Id).ToList();

        // Only members count: some organization routes also answer people who are not (yet) in it
        var active = batch.Active.Where(a => orgs.ContainsKey(a.Slug))
            .Select(a => (Org: orgs[a.Slug].Id, Day: orgs[a.Slug].Clock.LocalDate(a.Slot), a.UserId)).ToHashSet();
        if (active.Count > 0)
        {
            var userIds = active.Select(a => a.UserId).Distinct().ToList();
            var days = active.Select(a => a.Day).Distinct().ToList();
            var members = (await db.UserOrganizations.AsNoTracking()
                    .Where(uo => orgIds.Contains(uo.OrganizationId) && userIds.Contains(uo.UserId))
                    .Select(uo => new { uo.OrganizationId, uo.UserId }).ToListAsync(ct))
                .Select(m => (m.OrganizationId, m.UserId)).ToHashSet();
            var known = (await db.UsageMarks.AsNoTracking()
                    .Where(m => orgIds.Contains(m.OrganizationId) && days.Contains(m.Day))
                    .Select(m => new { m.OrganizationId, m.Day, m.UserId }).ToListAsync(ct))
                .Select(m => (m.OrganizationId, m.Day, m.UserId)).ToHashSet();
            foreach (var a in active)
                if (members.Contains((a.Org, a.UserId)) && !known.Contains(a))
                    db.UsageMarks.Add(new UsageMark { OrganizationId = a.Org, Day = a.Day, UserId = a.UserId });
        }

        foreach (var day in batch.Exports.Where(e => orgs.ContainsKey(e.Key.Slug))
                     .GroupBy(e => (Org: orgs[e.Key.Slug].Id, Day: orgs[e.Key.Slug].Clock.LocalDate(e.Key.Slot))))
        {
            var row = await db.UsageDays.FirstOrDefaultAsync(d => d.OrganizationId == day.Key.Org && d.Day == day.Key.Day, ct);
            if (row == null) db.UsageDays.Add(row = new UsageDay { OrganizationId = day.Key.Org, Day = day.Key.Day });
            row.Exports += day.Sum(e => e.Value);
        }
    }

    /// <summary>
    /// Opens today's row of every organization and completes the rows of days that have ended: members, distinct
    /// active members and members with push devices become numbers, then the marks are deleted.
    /// </summary>
    private static async Task CompleteDaysAsync(TimeTrackingDbContext db, DateTime nowUtc, CancellationToken ct)
    {
        var today = (await db.Organizations.AsNoTracking().Select(o => new { o.Id, o.TimeZone }).ToListAsync(ct))
            .ToDictionary(o => o.Id, o => OrgClock.For(o.TimeZone).Today(nowUtc));
        var open = await db.UsageDays.Where(d => d.ActiveMembers == null).ToListAsync(ct);
        var hasToday = open.Select(d => (d.OrganizationId, d.Day)).ToHashSet();
        foreach (var (orgId, day) in today)
            if (!hasToday.Contains((orgId, day))
                // Completed already: the organization moved to a time zone further west
                && !await db.UsageDays.AnyAsync(d => d.OrganizationId == orgId && d.Day == day, ct))
                db.UsageDays.Add(new UsageDay { OrganizationId = orgId, Day = day });

        var ended = open.Where(d => d.Day < today.GetValueOrDefault(d.OrganizationId)).ToList();
        if (ended.Count > 0)
        {
            var orgIds = ended.Select(d => d.OrganizationId).Distinct().ToList();
            var members = await db.UserOrganizations.AsNoTracking().Where(uo => orgIds.Contains(uo.OrganizationId))
                .GroupBy(uo => uo.OrganizationId).Select(g => new { g.Key, Count = g.Count() }).ToDictionaryAsync(g => g.Key, g => g.Count, ct);
            var push = await db.UserOrganizations.AsNoTracking()
                .Where(uo => orgIds.Contains(uo.OrganizationId) && db.PushSubscriptions.Any(p => p.UserId == uo.UserId))
                .GroupBy(uo => uo.OrganizationId).Select(g => new { g.Key, Count = g.Count() }).ToDictionaryAsync(g => g.Key, g => g.Count, ct);
            var marks = await db.UsageMarks.Where(m => orgIds.Contains(m.OrganizationId)).ToListAsync(ct);
            foreach (var row in ended)
            {
                var ofDay = marks.Where(m => m.OrganizationId == row.OrganizationId && m.Day == row.Day).ToList();
                row.Members = members.GetValueOrDefault(row.OrganizationId);
                row.PushMembers = push.GetValueOrDefault(row.OrganizationId);
                row.ActiveMembers = ofDay.Count;
            }
            // Also marks of days without a row
            db.UsageMarks.RemoveRange(marks.Where(m => m.Day < today[m.OrganizationId]));
        }
        await db.SaveChangesAsync(ct);
    }
}
