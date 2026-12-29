using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using FluentAssertions;
using TimeTracking.Api.Models;
using TimeTracking.Api.Models.Dtos;
using TimeTracking.Api.Services;
using Xunit;

namespace TimeTracking.Api.Tests.Controllers;

/// <summary>
/// The PDF pages themselves, with data the demo organization does not have. To look at them:
/// <c>PDF_SAMPLES=/some/dir dotnet test --filter FullyQualifiedName~ReportPdfTests</c> writes every PDF there.
/// </summary>
public partial class ReportPdfTests
{
    private const string LongName = "Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft";
    private static readonly User Max = Person("Max", "Müller");

    static ReportPdfTests() => QuestPDF.Settings.License = QuestPDF.Infrastructure.LicenseType.Community;

    private static User Person(string first, string last) => new() { FirstName = first, LastName = last, Email = "max.mueller@example.com" };

    private static string Save(string name, byte[] pdf)
    {
        if (Environment.GetEnvironmentVariable("PDF_SAMPLES") is { Length: > 0 } dir) File.WriteAllBytes(Path.Combine(dir, name + ".pdf"), pdf);
        return Encoding.Latin1.GetString(pdf);
    }

    [GeneratedRegex(@"/Type\s*/Page\b(?!s)")]
    private static partial Regex PageObject { get; }

    [GeneratedRegex(@"/BaseFont\s*/(?:[A-Z]{6}\+)?([\w-]+)")]
    private static partial Regex FontObject { get; }

    private static int Pages(string pdf) => PageObject.Count(pdf);

    private static DailyReportRow Row(DateOnly date, double worked = 8.5, int pause = 30, double target = 8, string? status = null,
        string? holiday = null, AbsenceType? absence = null, string? note = null, string? entries = null, bool vacation = false, bool core = false)
    {
        if (status == null && date.DayOfWeek is DayOfWeek.Saturday or DayOfWeek.Sunday) (worked, target, status) = (0, 0, "Weekend");
        var net = worked > 0 ? worked - pause / 60.0 : 0;
        return new DailyReportRow(date, date.DayOfWeek, target, worked, pause, net, net - target, 1234.5 - date.Day, status ?? "Worked",
            holiday, absence, note, entries ?? (worked > 0 ? "08:00-16:30" : ""), vacation, core);
    }

    /// <summary>December 2026 with every kind of day.</summary>
    private static List<DailyReportRow> December(string? note = null) => Enumerable.Range(1, 31).Select(d => new DateOnly(2026, 12, d)).Select(date => date.Day switch
    {
        2 => Row(date, worked: 6),
        3 => Row(date, 0, target: 8, status: "Missing"),
        4 => Row(date, status: "Needs Correction", entries: "08:00-?" + DailyReportAggregator.FailureMarker),
        7 => Row(date, 0, target: 0, status: "Sick", absence: AbsenceType.SickDay),
        8 => Row(date, 0, target: 0, status: "Business Trip", absence: AbsenceType.Other, note: note),
        9 => Row(date, worked: 5, core: true),
        10 => Row(date, worked: 8.5, entries: note ?? "08:00-12:00 | 12:30-17:00"),
        12 => Row(date, worked: 2, pause: 0, target: 0, status: "Weekend"),
        >= 21 and <= 23 => Row(date, 0, target: 0, status: "Vacation", absence: AbsenceType.Vacation, vacation: true),
        24 => Row(date, worked: 4, pause: 0, target: 4, status: "Half Holiday", holiday: "Heiligabend"),
        25 => Row(date, 0, target: 0, status: "Holiday", holiday: "1. Weihnachtstag"),
        _ => Row(date)
    }).ToList();

    [Theory]
    [InlineData("de")]
    [InlineData("en")]
    public void Month_FitsOnePage_AndUsesOnlyTheEmbeddedFonts(string lang)
    {
        var pdf = Save($"month-full-{lang}", ReportPdf.Month(ReportText.For(lang), "Müller Software GmbH", Max, 2026, 12, December(), 1203.5));

        Pages(pdf).Should().Be(1, "a month of 31 ordinary days belongs on one sheet");
        FontObject.Matches(pdf).Select(m => m.Groups[1].Value).Distinct().Should()
            .Contain(["Inter-Regular", "SpaceGrotesk-Medium"]).And.OnlyContain(f => f.StartsWith("Inter-") || f.StartsWith("SpaceGrotesk-"));
    }

    [Fact]
    public void Month_WithLongNamesAndNotes_ContinuesOnFurtherPages()
    {
        // The longest note (500 characters, several entries a day), unbreakable words, letters the fonts do not have
        var note = string.Join(" | ", Enumerable.Repeat($"08:00-12:00 (Besprechung 🎉 العربية {LongName} Кирилл {new string('x', 380)})", 3));
        var pdf = Save("month-long", ReportPdf.Month(ReportText.De, $"{LongName} {LongName} GmbH & Co. KG", Person(LongName, LongName), 2026, 12, December(note), -1203.5));
        Pages(pdf).Should().BeInRange(2, 5);
    }

    [Fact]
    public void Month_WithADayLongerThanAPage_StillRenders()
    {
        var entries = string.Join(" | ", Enumerable.Repeat("08:00-08:10 (" + string.Concat(Enumerable.Repeat("Wartung ", 60)) + ")", 20));
        Pages(Save("month-huge-day", ReportPdf.Month(ReportText.De, "Müller Software GmbH", Max, 2026, 12, December(entries), 0))).Should().BeGreaterThan(3);
    }

    [Theory]
    [InlineData("de")]
    [InlineData("en")]
    public void EmptyPeriods_AreOnePage(string lang)
    {
        Pages(Save($"month-empty-{lang}", ReportPdf.Month(ReportText.For(lang), "Müller Software GmbH", Max, 2020, 2, [], 0))).Should().Be(1);
        Pages(Save($"year-empty-{lang}", ReportPdf.Year(ReportText.For(lang), "Müller Software GmbH", Max, 2020, [], 0))).Should().Be(1);
    }

    [Theory]
    [InlineData("de")]
    [InlineData("en")]
    public void Year_FitsOnePage(string lang)
    {
        var months = Enumerable.Range(1, 12).Select(m => new ReportPdf.MonthSummary(m, 168, 180, 168 + (m % 3 - 1) * 4.25, (m % 3 - 1) * 4.25,
            m * 101.25 - 600, 20, m == 4 ? 2 : 0, m == 8 ? 15 : 0, m == 2 ? 3 : 0, m == 12 ? 3 : 0)).ToList();
        Pages(Save($"year-full-{lang}", ReportPdf.Year(ReportText.For(lang), "Müller Software GmbH", Max, 2026, months, 615))).Should().Be(1);
    }

    [Theory]
    [InlineData("de", 12, 1)]
    [InlineData("en", 12, 1)]
    [InlineData("de", 120, 8)]
    public void Accounting_BreaksIntoPages(string lang, int people, int atMostPages)
    {
        var summary = new AccountingSummaryResponse
        {
            Year = 2026, Month = 12, IsClosed = lang == "de",
            Members = Enumerable.Range(1, people).Select(i => new AccountingMemberSummary
            {
                UserId = i, PersonnelNumber = i % 4 == 0 ? null : people > 12 && i % 7 == 0 ? new string('9', 50) : $"P-{i:000}",
                Name = people > 12 && i % 9 == 0 ? $"{LongName} {LongName}" : $"Anna Schmidt {i}", Email = $"p{i}@example.com", IsFormerMember = i % 5 == 0,
                TargetHours = 168, WorkedHours = 160 + i, OvertimeHours = i - 8, OvertimeBalance = 9999.99 - i,
                VacationDays = i % 3 == 0 ? 2.5 : 0, SickDays = i % 6 == 0 ? 1 : 0, OtherAbsenceDays = i % 8 == 0 ? 3 : 0, FailureEntryCount = i % 10 == 0 ? 2 : 0
            }).ToList()
        };
        var pages = Pages(Save($"accounting-{people}-{lang}", ReportPdf.Accounting(ReportText.For(lang), "Müller Software GmbH", summary)));
        pages.Should().BeInRange(people > 100 ? 3 : 1, atMostPages);
    }

    [Fact]
    public void ReportText_HasTheSameKeysAndPlaceholdersInBothLanguages()
    {
        Dictionary<string, string> Texts(string name) =>
            (Dictionary<string, string>)typeof(ReportText).GetField(name, BindingFlags.NonPublic | BindingFlags.Static)!.GetValue(null)!;
        var (german, english) = (Texts("German"), Texts("English"));
        german.Keys.Should().BeEquivalentTo(english.Keys);
        foreach (var (key, text) in german)
            Regex.Matches(text, @"\{\d\}").Select(m => m.Value).Should().BeEquivalentTo(Regex.Matches(english[key], @"\{\d\}").Select(m => m.Value), key);
    }
}
