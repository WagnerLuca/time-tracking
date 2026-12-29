using System.Globalization;
using QuestPDF.Drawing;
using QuestPDF.Fluent;
using QuestPDF.Helpers;
using QuestPDF.Infrastructure;

namespace TimeTracking.Api.Services;

/// <summary>
/// The look of every PDF: the web app's "Einfach" design in its light colours. White paper, everything from the left
/// edge, Space Grotesk for the headline and the one big figure, Inter with tabular figures for the rest, hairlines
/// instead of boxes. The fonts are embedded (Fonts/, see the README there), so nothing depends on the server's fonts.
/// Colours carry meaning only, and never alone: a sign or a word always says the same (reports get printed in black and white).
/// </summary>
internal static class ReportStyle
{
    // frontend/src/lib/theme/wl-tokens.fallback.css, light mode
    public static readonly Color Ink = Color.FromHex("#2A2B2E");
    public static readonly Color Muted = Color.FromHex("#6B6B71");
    public static readonly Color Line = Color.FromHex("#E6E3DB");
    /// <summary>Between two weeks.</summary>
    public static readonly Color WeekLine = Color.FromHex("#B9B6AD");
    public static readonly Color StrongLine = Color.FromHex("#898782");
    /// <summary>Target reached, vacation.</summary>
    public static readonly Color Good = Color.FromHex("#49725C");
    /// <summary>Under the target, needs correction.</summary>
    public static readonly Color Bad = Color.FromHex("#8F3D3D");
    /// <summary>Sick.</summary>
    public static readonly Color Sick = Color.FromHex("#52616F");
    /// <summary>Any other absence.</summary>
    public static readonly Color Other = Color.FromHex("#3F5F7D");

    public const string None = "–";

    private const string TextFont = "Inter";
    private const string DisplayFont = "Space Grotesk";

    private static readonly TextStyle Body = TextStyle.Default.FontFamily(TextFont).FontSize(8.5f).FontColor(Ink)
        .LineHeight(1.25f).EnableFontFeature(FontFeatures.TabularFigures);
    // The text font as fallback: Space Grotesk has no Cyrillic or Greek letters
    private static readonly TextStyle Display = TextStyle.Default.FontFamily(DisplayFont, TextFont).Weight(FontWeight.Medium)
        .LineHeight(1.1f).LetterSpacing(-0.02f).DisableFontFeature(FontFeatures.TabularFigures);

    static ReportStyle()
    {
        var assembly = typeof(ReportStyle).Assembly;
        foreach (var name in assembly.GetManifestResourceNames().Where(n => n.EndsWith(".ttf", StringComparison.Ordinal)))
            FontManager.RegisterFontFromEmbeddedResource(assembly, name);
        // An emoji in a note must not make the whole export fail; it is left out instead
        QuestPDF.Settings.ThrowOnMissingTextGlyphs = false;
    }

    /// <summary>
    /// A report: the head (kind of report, headline, one line below it, optional muted line), the content, and on every
    /// page the footer with <paramref name="footer"/> (organization, person, period), the creation time and "page x of y".
    /// </summary>
    public static byte[] Render(ReportText t, PageSize size, string kind, string headline, string subline, string? detail,
        string footer, Action<ColumnDescriptor> content) =>
        Document.Create(document => document.Page(page =>
        {
            page.Size(size);
            page.MarginHorizontal(40);
            page.MarginTop(40);
            page.MarginBottom(28);
            page.PageColor(Colors.White);
            page.DefaultTextStyle(Body);

            page.Content().Column(column =>
            {
                column.Item().Text(kind).FontColor(Muted).FontSize(9);
                column.Item().PaddingTop(3).Text(headline).Style(Display).FontSize(24);
                column.Item().PaddingTop(3).Text(subline).FontSize(10.5f);
                if (detail != null) column.Item().Text(detail).FontColor(Muted);
                content(column);
            });

            page.Footer().PaddingTop(12).DefaultTextStyle(x => x.FontSize(7.5f).FontColor(Muted)).Row(row =>
            {
                row.Spacing(24);
                row.RelativeItem().Text(footer).ClampLines(1);
                row.AutoItem().Text(string.Format(t["pdf.generated"],
                    DateTime.UtcNow.ToString($"{t.DateFormat} HH:mm", CultureInfo.InvariantCulture)));
                row.AutoItem().Text(text =>
                {
                    text.Span(t["pdf.page"]);
                    text.CurrentPageNumber();
                    text.Span(t["pdf.pageOf"]);
                    text.TotalPages();
                });
            });
        }))
        .WithMetadata(new DocumentMetadata { Title = $"{headline} · {subline}", Subject = kind, Language = t.IsGerman ? "de-DE" : "en-GB" })
        .GeneratePdf();

    /// <summary>The one figure that matters, with its name above it and one sentence below.</summary>
    public static void BigFigure(this ColumnDescriptor column, string label, string value, Color color, string sentence)
    {
        column.Item().PaddingTop(18).Text(label).FontColor(Muted).FontSize(9);
        column.Item().Text(value).Style(Display).FontSize(36).FontColor(color);
        column.Item().PaddingTop(2).Text(sentence).FontSize(10.5f);
    }

    /// <summary>A quiet line below the sentence or the table.</summary>
    public static void Hint(this ColumnDescriptor column, string text, float above = 3, Color? color = null) =>
        column.Item().PaddingTop(above).Text(text).FontColor(color ?? Muted);

    /// <summary>One column of a report table; without a width it shares what is left.</summary>
    public record Column(string Title, float? Width = null, bool Right = true, float Share = 1);

    /// <summary>What one cell shows. <paramref name="Color"/> null = ordinary ink.</summary>
    public record Cell(string Text, Color? Color = null, bool Strong = false)
    {
        public static implicit operator Cell(string text) => new(text);
    }

    /// <summary>One row: <paramref name="Quiet"/> greys out every cell without a colour of its own, <paramref name="Break"/>
    /// draws a stronger line above it in that colour (a new week, the total).</summary>
    public record Row(Cell[] Cells, bool Quiet = false, Color? Break = null);

    /// <summary>A table of hairlines; its header repeats on every page. <paramref name="units"/> says above it what its
    /// numbers count (below, it could end up alone on a last page).</summary>
    public static void Table(this ColumnDescriptor column, string units, Column[] columns, IEnumerable<Row> rows, float rowPadding = 2.5f)
    {
        const float gap = 8;
        column.Item().PaddingTop(16).Text(units).FontColor(Muted).FontSize(7.5f);
        column.Item().PaddingTop(8).Table(table =>
        {
            table.ColumnsDefinition(definition =>
            {
                foreach (var c in columns)
                    if (c.Width is float width) definition.ConstantColumn(width);
                    else definition.RelativeColumn(c.Share);
            });

            IContainer Place(IContainer cell, int i) =>
                cell.PaddingRight(i == columns.Length - 1 ? 0 : gap)
                    // Text right after a column of numbers needs more air than two columns of the same kind
                    .PaddingLeft(i > 0 && !columns[i].Right && columns[i - 1].Right ? gap : 0);

            table.Header(header =>
            {
                for (var i = 0; i < columns.Length; i++)
                {
                    var title = Place(header.Cell().BorderBottom(0.75f).BorderColor(StrongLine).PaddingBottom(4).AlignBottom(), i)
                        .Text(columns[i].Title).FontColor(Muted).FontSize(8);
                    if (columns[i].Right) title.AlignRight();
                }
            });

            var first = true;
            foreach (var row in rows)
            {
                for (var i = 0; i < columns.Length; i++)
                {
                    var (text, color, strong) = row.Cells[i];
                    var cell = first
                        ? table.Cell()
                        : table.Cell().BorderTop(0.5f).BorderColor(row.Break ?? Line);
                    var span = Place(cell.PaddingVertical(rowPadding), i).Text(text).FontColor(color ?? (row.Quiet ? Muted : Ink));
                    if (columns[i].Right) span.AlignRight();
                    if (strong) span.SemiBold();
                }
                first = false;
            }
        });
    }

    /// <summary>Hours with their unit, for the figures outside a table.</summary>
    public static string Hours(ReportText t, double hours) => $"{Number(t, hours)} h";

    public static string SignedHours(ReportText t, double hours) => $"{Signed(t, hours)} h";

    /// <summary>Hours in a table (its columns are all hours, the unit is said once).</summary>
    public static string Number(ReportText t, double hours) => hours.ToString("F2", t.Numbers);

    public static string Signed(ReportText t, double hours) => hours.ToString("+0.00;-0.00;0.00", t.Numbers);

    /// <summary>A difference in the colour of its sign, as it is printed (0,00 is neither).</summary>
    public static Cell Difference(ReportText t, double hours) => new(Signed(t, hours), SignColor(hours));

    public static Color? SignColor(double hours) => Math.Round(hours, 2) switch { < 0 => Bad, > 0 => Good, _ => (Color?)null };
}
