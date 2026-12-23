namespace TimeTracking.Api.Models;

/// <summary>
/// Response times of one endpoint in one UTC hour (server-wide, <c>docs/ANALYTICS.md</c>): counts and a fixed
/// histogram only: the route <i>template</i> (never the path with its ids and slugs), no user, no organization.
/// </summary>
public class RequestMetric
{
    public long Id { get; set; }
    public DateTime Hour { get; set; }
    public required string Method { get; set; }
    public required string Route { get; set; }
    public int Requests { get; set; }
    /// <summary>4xx answers (and requests the client gave up on).</summary>
    public int ClientErrors { get; set; }
    /// <summary>5xx answers.</summary>
    public int ServerErrors { get; set; }
    public double TotalMs { get; set; }
    public double MaxMs { get; set; }
    /// <summary>SQL commands sent by EF (0 with the in-memory database).</summary>
    public long SqlCommands { get; set; }

    // Requests per duration class, see DurationHistogram.UpperBoundsMs (plain columns, so SQL can sum them)
    public int B0 { get; set; }
    public int B1 { get; set; }
    public int B2 { get; set; }
    public int B3 { get; set; }
    public int B4 { get; set; }
    public int B5 { get; set; }
    public int B6 { get; set; }
    public int B7 { get; set; }
    public int B8 { get; set; }
    public int B9 { get; set; }
    public int B10 { get; set; }
    public int B11 { get; set; }
    public int B12 { get; set; }
    public int B13 { get; set; }
}

/// <summary>
/// Usage of one organization on one org-local day, as counts only. The row appears while the day runs (so a day
/// without one was not recorded) and is completed after the day ended.
/// </summary>
public class UsageDay
{
    public long Id { get; set; }
    public int OrganizationId { get; set; }
    public DateOnly Day { get; set; }
    /// <summary>CSV and PDF files downloaded for this organization.</summary>
    public int Exports { get; set; }
    /// <summary>Members at the end of the day; null while the day is running.</summary>
    public int? Members { get; set; }
    /// <summary>Distinct members who used the app in this organization; null while the day is running.</summary>
    public int? ActiveMembers { get; set; }
    /// <summary>Members with at least one push device; null while the day is running.</summary>
    public int? PushMembers { get; set; }

    public Organization Organization { get; set; } = null!;
}

/// <summary>
/// "This member used the app today": needed to count each member once per day across restarts. Exists only until the
/// org-local day has ended, then <see cref="UsageDay.ActiveMembers"/> takes the count and the marks are deleted.
/// Readable by the system only (row-level security), never by any request.
/// </summary>
public class UsageMark
{
    public int OrganizationId { get; set; }
    public DateOnly Day { get; set; }
    public int UserId { get; set; }

    public Organization Organization { get; set; } = null!;
    public User User { get; set; } = null!;
}
