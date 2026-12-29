using TimeTracking.Api.Models.Dtos;
using Microsoft.EntityFrameworkCore;
using TimeTracking.Api.Data;
using TimeTracking.Api.Models;

namespace TimeTracking.Api.Services;

public class PdfReportService : IPdfReportService
{
    private readonly TimeTrackingDbContext _context;
    private readonly ILogger<PdfReportService> _logger;

    public PdfReportService(TimeTrackingDbContext context, ILogger<PdfReportService> logger)
    {
        _context = context;
        _logger = logger;
    }

    public async Task<ServiceResult<byte[]>> GenerateMonthlyReportAsync(
        string slug, int callerUserId, int targetUserId, int year, int month, string? lang = null, bool forAccounting = false)
    {
        if (month is < 1 or > 12)
            return ServiceResult.BadRequest<byte[]>("Month must be between 1 and 12.");

        var context = await ResolveReportContextAsync(slug, callerUserId, targetUserId, forAccounting);
        if (context.Error != null) return ServiceResult.Fail<byte[]>(context.Error.Value, context.ErrorMessage!);

        var dateFrom = new DateOnly(year, month, 1);
        var dateTo = dateFrom.AddMonths(1).AddDays(-1);

        var (rows, overallCumulative) = await DailyReportAggregator.BuildWithRunningTotalAsync(
            _context, targetUserId, context.Org!.Id, dateFrom, dateTo, context.Membership!.InitialOvertimeHours);
        // Accounting sees hours and absence kinds, not the personal notes on absences
        if (forAccounting) rows = rows.Select(r => r with { AbsenceNote = null }).ToList();

        var t = ReportText.For(lang);
        var bytes = ReportPdf.Month(t, context.Org.Name, context.TargetUser!, year, month, rows, overallCumulative);

        _logger.LogInformation(
            "Monthly PDF report generated for user {TargetUserId} in org {OrgSlug} ({Year}-{Month}) by user {CallerId}",
            targetUserId, slug, year, month, callerUserId);

        return ServiceResult.Ok(bytes);
    }

    public async Task<ServiceResult<byte[]>> GenerateYearlyReportAsync(
        string slug, int callerUserId, int targetUserId, int year, string? lang = null)
    {
        var context = await ResolveReportContextAsync(slug, callerUserId, targetUserId);
        if (context.Error != null) return ServiceResult.Fail<byte[]>(context.Error.Value, context.ErrorMessage!);

        var dateFrom = new DateOnly(year, 1, 1);
        var dateTo = new DateOnly(year, 12, 31);

        var (rows, overallCumulative) = await DailyReportAggregator.BuildWithRunningTotalAsync(
            _context, targetUserId, context.Org!.Id, dateFrom, dateTo, context.Membership!.InitialOvertimeHours);

        var monthSummaries = rows
            .GroupBy(r => r.Date.Month)
            .OrderBy(g => g.Key)
            .Select(g => new ReportPdf.MonthSummary(
                g.Key,
                TargetHours: g.Sum(r => r.TargetHours),
                WorkedHours: g.Sum(r => r.WorkedHours),
                NetWorkedHours: g.Sum(r => r.NetWorkedHours),
                Overtime: g.Sum(r => r.Overtime),
                CumulativeOvertimeAtEnd: g.Last().CumulativeOvertime,
                WorkedDays: g.Count(r => r.Status == "Worked"),
                MissingDays: g.Count(r => r.Status == "Missing"),
                VacationDays: g.Count(r => r.CountsAsVacation),
                SickDays: g.Count(r => r.AbsenceType == AbsenceType.SickDay),
                HolidayDays: g.Count(r => r.HolidayName != null)
            ))
            .ToList();

        var bytes = ReportPdf.Year(ReportText.For(lang), context.Org.Name, context.TargetUser!, year, monthSummaries, overallCumulative);

        _logger.LogInformation(
            "Yearly PDF report generated for user {TargetUserId} in org {OrgSlug} ({Year}) by user {CallerId}",
            targetUserId, slug, year, callerUserId);

        return ServiceResult.Ok(bytes);
    }

    // ────────────────────────────────────────────────────
    //  Shared context resolution (org, membership, permission)
    // ────────────────────────────────────────────────────

    public async Task<ServiceResult<List<BalancePoint>>> GetBalanceHistoryAsync(
        string slug, int callerUserId, int targetUserId, DateOnly? from, DateOnly? to)
    {
        var context = await ResolveReportContextAsync(slug, callerUserId, targetUserId);
        if (context.Error != null)
            return ServiceResult.Fail<List<BalancePoint>>(context.Error.Value, context.ErrorMessage!);

        // Today is still running (its target counts in full from the morning on), so the line ends yesterday
        var yesterday = OrgClock.For(context.Org).Today().AddDays(-1);
        var last = to ?? yesterday;
        var first = from ?? last.AddDays(-83);
        if (EntryTimes.ValidateRange(first, last) is string error)
            return ServiceResult.BadRequest<List<BalancePoint>>(error);
        if (last > yesterday) last = yesterday;
        if (first > last) return ServiceResult.Ok(new List<BalancePoint>());

        var (rows, _) = await DailyReportAggregator.BuildWithRunningTotalAsync(
            _context, targetUserId, context.Org!.Id, first, last, context.Membership!.InitialOvertimeHours);
        return ServiceResult.Ok(rows.Where(r => r.Date >= first && r.Date <= last).OrderBy(r => r.Date)
            .Select(r => new BalancePoint { Date = r.Date, BalanceHours = Math.Round(r.CumulativeOvertime, 2) }).ToList());
    }

    public async Task<ServiceResult<BalanceResponse>> GetBalanceAsync(string slug, int callerUserId, int targetUserId)
    {
        var context = await ResolveReportContextAsync(slug, callerUserId, targetUserId);
        if (context.Error != null)
            return ServiceResult.Fail<BalanceResponse>(context.Error.Value, context.ErrorMessage!);

        var clock = OrgClock.For(context.Org);
        var today = clock.Today();
        var weekStart = today.AddDays(-(((int)today.DayOfWeek + 6) % 7));
        var monthStart = new DateOnly(today.Year, today.Month, 1);
        var periodStart = weekStart < monthStart ? weekStart : monthStart;

        var (rows, cumulative) = await DailyReportAggregator.BuildWithRunningTotalAsync(
            _context, targetUserId, context.Org!.Id, periodStart, today, context.Membership!.InitialOvertimeHours);

        PeriodBalance Period(DateOnly from)
        {
            var inPeriod = rows.Where(r => r.Date >= from && r.Date <= today).ToList();
            return new PeriodBalance
            {
                From = from,
                To = today,
                TargetHours = Math.Round(inPeriod.Sum(r => r.TargetHours), 2),
                WorkedHours = Math.Round(inPeriod.Sum(r => r.NetWorkedHours), 2),
                OvertimeHours = Math.Round(inPeriod.Sum(r => r.Overtime), 2)
            };
        }

        // Day/week breakdowns for the dashboard charts: planned targets for the whole week/month
        // (incl. upcoming days), overtime only for counted days (from the first entry up to today)
        var weekEnd = weekStart.AddDays(6);
        var monthEnd = monthStart.AddMonths(1).AddDays(-1);
        var planned = (await DailyReportAggregator.BuildAsync(_context, targetUserId, context.Org.Id,
                periodStart, weekEnd > monthEnd ? weekEnd : monthEnd, 0, includeFuture: true))
            .ToDictionary(r => r.Date);
        var counted = rows.ToDictionary(r => r.Date);

        DayBalance Day(DateOnly date) => new()
        {
            Date = date,
            TargetHours = Math.Round(planned.GetValueOrDefault(date)?.TargetHours ?? 0, 2),
            WorkedHours = Math.Round(planned.GetValueOrDefault(date)?.NetWorkedHours ?? 0, 2),
            OvertimeHours = Math.Round(counted.GetValueOrDefault(date)?.Overtime ?? 0, 2),
            IsCounted = counted.ContainsKey(date)
        };

        var monthWeeks = new List<PeriodBalance>();
        for (var from = monthStart; from <= monthEnd; )
        {
            var to = from.AddDays(6 - (((int)from.DayOfWeek + 6) % 7));
            if (to > monthEnd) to = monthEnd;
            var days = Enumerable.Range(0, to.DayNumber - from.DayNumber + 1).Select(i => Day(from.AddDays(i))).ToList();
            monthWeeks.Add(new PeriodBalance
            {
                From = from,
                To = to,
                TargetHours = Math.Round(days.Sum(d => d.TargetHours), 2),
                WorkedHours = Math.Round(days.Sum(d => d.WorkedHours), 2),
                OvertimeHours = Math.Round(days.Sum(d => d.OvertimeHours), 2)
            });
            from = to.AddDays(1);
        }

        var failures = await _context.TimeEntries.AsNoTracking()
            .CountAsync(e => e.UserId == targetUserId && e.OrganizationId == context.Org.Id && e.IsFailure);

        return ServiceResult.Ok(new BalanceResponse
        {
            CumulativeOvertimeHours = Math.Round(cumulative, 2),
            InitialOvertimeHours = context.Membership.InitialOvertimeHours,
            Today = Period(today),
            Week = Period(weekStart),
            Month = Period(monthStart),
            WeekDays = Enumerable.Range(0, 7).Select(i => Day(weekStart.AddDays(i))).ToList(),
            MonthWeeks = monthWeeks,
            FailureEntryCount = failures
        });
    }

    private record ReportContext(
        Organization? Org, UserOrganization? Membership, User? TargetUser,
        ServiceErrorType? Error, string? ErrorMessage);

    /// <param name="forAccounting">The caller was authorized for the accounting panel: no visibility check, and
    /// former members (left the organization) are found too.</param>
    private async Task<ReportContext> ResolveReportContextAsync(string slug, int callerUserId, int targetUserId, bool forAccounting = false)
    {
        var org = await _context.Organizations.AsNoTracking().FirstOrDefaultAsync(o => o.Slug == slug);
        if (org == null)
            return new ReportContext(null, null, null, ServiceErrorType.NotFound, "Organization not found");

        var memberships = _context.UserOrganizations.AsNoTracking();
        if (forAccounting) memberships = memberships.IgnoreQueryFilters();
        var membership = await memberships
            .Include(uo => uo.User)
            .FirstOrDefaultAsync(uo => uo.OrganizationId == org.Id && uo.UserId == targetUserId);
        if (membership == null)
            return new ReportContext(null, null, null, ServiceErrorType.NotFound, "Member not found in this organization");
        if (forAccounting) return new ReportContext(org, membership, membership.User, null, null);

        switch ((await MemberVisibility.ForCallerAsync(_context, org, callerUserId)).Check(targetUserId, MemberInfo.TrackedTime))
        {
            case ServiceErrorType.NotFound:
                return new ReportContext(null, null, null, ServiceErrorType.NotFound, "Member not found in this organization");
            case ServiceErrorType.Forbidden:
                return new ReportContext(null, null, null, ServiceErrorType.Forbidden,
                    "You do not have permission to export this member's report.");
        }

        return new ReportContext(org, membership, membership.User, null, null);
    }
}
