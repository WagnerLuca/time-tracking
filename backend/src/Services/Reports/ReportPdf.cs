using System.Globalization;
using QuestPDF.Helpers;
using TimeTracking.Api.Models;
using TimeTracking.Api.Models.Dtos;
using static TimeTracking.Api.Services.ReportStyle;

namespace TimeTracking.Api.Services;

/// <summary>What the three PDF reports show; how it looks is <see cref="ReportStyle"/>. Nothing here reads data.</summary>
internal static class ReportPdf
{
    public record MonthSummary(
        int Month, double TargetHours, double WorkedHours, double NetWorkedHours,
        double Overtime, double CumulativeOvertimeAtEnd,
        int WorkedDays, int MissingDays, int VacationDays, int SickDays, int HolidayDays);

    /// <summary>One member, one month, day by day.</summary>
    public static byte[] Month(ReportText t, string orgName, User member, int year, int month, List<DailyReportRow> rows, double overallCumulative)
    {
        var period = $"{t.Month(month)} {year}";
        return Member(t, orgName, member, t["pdf.monthlyTitle"], period, column =>
        {
            Balance(column, t, period, rows.Count == 0 ? null : rows[^1].Date, overallCumulative,
                rows.Sum(r => r.TargetHours), rows.Sum(r => r.NetWorkedHours), rows.Sum(r => r.Overtime),
                rows.Count(r => r.CountsAsVacation), rows.Count(r => r.AbsenceType == AbsenceType.SickDay), rows.Count(r => r.HolidayName != null));
            if (rows.Count == 0) return;
            column.Table(t["pdf.decimalHours"],
                [
                    // English dates are wider, "Gearbeitet" is wider than "Worked"
                    new(t["pdf.date"], t.IsGerman ? 73 : 84, Right: false), new(t["pdf.target"], 38), new(t["pdf.worked"], t.IsGerman ? 54 : 43), new(t["pdf.net"], 40),
                    new(t["pdf.overtime"], 46), new(t["pdf.cumul"], 54), new(t["pdf.status"], 88, Right: false), new(t["pdf.note"], Right: false)
                ],
                rows.Select(row => Day(t, row)));
        });
    }

    /// <summary>One member, one year, month by month.</summary>
    public static byte[] Year(ReportText t, string orgName, User member, int year, List<MonthSummary> months, double overallCumulative)
    {
        var period = year.ToString(CultureInfo.InvariantCulture);
        return Member(t, orgName, member, t["pdf.yearlyTitle"], period, column =>
        {
            Balance(column, t, period, null, overallCumulative,
                months.Sum(m => m.TargetHours), months.Sum(m => m.NetWorkedHours), months.Sum(m => m.Overtime),
                months.Sum(m => m.VacationDays), months.Sum(m => m.SickDays), months.Sum(m => m.HolidayDays), empty: months.Count == 0);
            if (months.Count == 0) return;
            column.Table($"{t["pdf.decimalHours"]} {t["pdf.restInDays"]}",
                [
                    new(t["pdf.month"], 68, Right: false), new(t["pdf.target"], 52), new(t["pdf.workedNet"], 60), new(t["pdf.balance"], 54), new(t["pdf.cumul"], 60),
                    new(t["pdf.workedDays"]), new(t["pdf.missing"]), new(t["pdf.vacation"]), new(t["pdf.sick"]), new(t["pdf.holidays"], Share: 1.15f)
                ],
                months.Select(m => new Row(
                [
                    t.Month(m.Month), Number(t, m.TargetHours), Number(t, m.NetWorkedHours), Difference(t, m.Overtime), Signed(t, m.CumulativeOvertimeAtEnd),
                    Count(t, m.WorkedDays), Count(t, m.MissingDays, Bad), Count(t, m.VacationDays), Count(t, m.SickDays), Count(t, m.HolidayDays)
                ])),
                rowPadding: 5);
        });
    }

    /// <summary>Every member's totals of one month, for the accounting.</summary>
    public static byte[] Accounting(ReportText t, string orgName, AccountingSummaryResponse summary)
    {
        var members = summary.Members;
        var period = $"{t.Month(summary.Month)} {summary.Year}";
        var corrections = members.Sum(m => m.FailureEntryCount);
        var overtime = members.Sum(m => m.OvertimeHours);
        return Render(t, PageSizes.A4.Landscape(), t["pdf.accountingTitle"], period,
            $"{orgName} · {t[summary.IsClosed ? "pdf.closed" : "pdf.open"]}", null, $"{period} · {orgName}", column =>
            {
                column.BigFigure(t["pdf.workedNet"], Hours(t, members.Sum(m => m.WorkedHours)), Ink,
                    string.Format(t["pdf.accountingSentence"], Counted(t, members.Count, "person"),
                        Hours(t, members.Sum(m => m.TargetHours)), SignedHours(t, overtime)));
                if (corrections > 0) column.Hint(Counted(t, corrections, "correction"), color: Bad);
                column.Table($"{t["pdf.decimalHours"]} {t["pdf.absencesInDays"]}",
                    [
                        new(t["pdf.member"], Right: false), new(t["pdf.personnelNo"], 74, Right: false),
                        new(t["pdf.target"], 62), new(t["pdf.workedNet"], 92), new(t["pdf.balance"], 62), new(t["pdf.overallCumulative"], 72),
                        new(t["pdf.vacation"], 52), new(t["pdf.sick"], 48), new(t["pdf.otherAbsences"], 56), new(t["pdf.corrections"], 62)
                    ],
                    members.Select(m => new Row(
                    [
                        m.IsFormerMember ? $"{m.Name} ({t["pdf.former"]})" : m.Name, m.PersonnelNumber ?? "",
                        Number(t, m.TargetHours), Number(t, m.WorkedHours), Difference(t, m.OvertimeHours), Signed(t, m.OvertimeBalance),
                        Count(t, m.VacationDays), Count(t, m.SickDays), Count(t, m.OtherAbsenceDays), Count(t, m.FailureEntryCount, Bad)
                    ])).Append(new Row(
                    [
                        Total(t["pdf.total"]), "", Total(Number(t, members.Sum(m => m.TargetHours))), Total(Number(t, members.Sum(m => m.WorkedHours))),
                        Difference(t, overtime) with { Strong = true }, "",
                        Total(Days(t, members.Sum(m => m.VacationDays))), Total(Days(t, members.Sum(m => m.SickDays))),
                        Total(Days(t, members.Sum(m => m.OtherAbsenceDays))), Total(Days(t, corrections))
                    ], Break: StrongLine)),
                    rowPadding: 4);
            });
    }

    private static byte[] Member(ReportText t, string orgName, User member, string kind, string period,
        Action<QuestPDF.Fluent.ColumnDescriptor> content)
    {
        var name = $"{member.FirstName} {member.LastName}";
        // The period first: a very long name or organization is cut off at the end of the footer's line
        return Render(t, PageSizes.A4, kind, name, $"{period} · {orgName}", member.Email, $"{period} · {name} · {orgName}", content);
    }

    /// <summary>The overall balance, how the period adds to it, and its days off.</summary>
    private static void Balance(QuestPDF.Fluent.ColumnDescriptor column, ReportText t, string period, DateOnly? on, double overall,
        double target, double net, double overtime, int vacation, int sick, int holidays, bool? empty = null)
    {
        var label = on is DateOnly day
            ? string.Format(t["pdf.overallOn"], day.ToString(t.DateFormat, CultureInfo.InvariantCulture))
            : t["pdf.overallCumulative"];
        column.BigFigure(label, SignedHours(t, overall), SignColor(overall) ?? Ink,
            empty ?? on == null
                ? string.Format(t["pdf.nothing"], period)
                : string.Format(t["pdf.memberSentence"], period, Hours(t, net), Hours(t, target), SignedHours(t, overtime)));
        column.Hint(string.Join(" · ", $"{t["pdf.vacation"]}: {Counted(t, vacation, "day")}", $"{t["pdf.sick"]}: {Counted(t, sick, "day")}",
            $"{t["pdf.holidays"]}: {holidays}"));
    }

    private static Row Day(ReportText t, DailyReportRow row)
    {
        var off = row.Status is "Weekend" or "Day Off";
        var worked = row.WorkedHours > 0;
        return new Row(
        [
            $"{t.Day(row.DayOfWeek)} {row.Date.ToString(t.DateFormat, CultureInfo.InvariantCulture)}",
            off ? Nothing : Number(t, row.TargetHours),
            worked ? Number(t, row.WorkedHours) : Nothing,
            worked ? Number(t, row.NetWorkedHours) : Nothing,
            off && !worked ? Nothing : Difference(t, row.Overtime),
            Signed(t, row.CumulativeOvertime),
            new Cell(t.RowStatus(row), StatusColor(row)),
            Note(t, row)
        ], Quiet: !worked && (off || row.Status == "Holiday"), Break: row.DayOfWeek == DayOfWeek.Monday ? WeekLine : (QuestPDF.Infrastructure.Color?)null);
    }

    private static QuestPDF.Infrastructure.Color? StatusColor(DailyReportRow row) => row switch
    {
        { Status: "Needs Correction" or "Missing" } or { CoreHoursMissed: true } => Bad,
        { CountsAsVacation: true } => Good,
        { AbsenceType: AbsenceType.SickDay } => Sick,
        { AbsenceType: not null } => Other,
        _ => Muted
    };

    private static string Note(ReportText t, DailyReportRow row)
    {
        if (row.HolidayName != null) return row.HolidayName;
        // The status already names the absence, unless the day needs a correction
        if (row.AbsenceType != null) return row.AbsenceNote ?? (row.Status == "Needs Correction" ? t.Absence(row.AbsenceType.Value) : "");
        return t.EntrySummary(row.EntrySummary);
    }

    private static readonly Cell Nothing = new(None, Muted);

    private static Cell Total(string text) => new(text, Strong: true);

    private static string Days(ReportText t, double days) => days.ToString("0.#", t.Numbers);

    /// <summary>A number of days or entries: zero stays quiet, so what is there stands out.</summary>
    private static Cell Count(ReportText t, double n, QuestPDF.Infrastructure.Color? color = null) => new(Days(t, n), n == 0 ? Muted : color);

    private static string Counted(ReportText t, int n, string noun) => $"{n} {t[$"pdf.{noun}.{(n == 1 ? "one" : "other")}"]}";
}
