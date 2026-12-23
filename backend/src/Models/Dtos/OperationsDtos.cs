namespace TimeTracking.Api.Models.Dtos;

/// <summary>Whether the caller may open the server's response times.</summary>
public record OperationsAccessResponse
{
    public bool Operator { get; init; }
}

/// <summary>Server-wide response times of a period, written once a minute.</summary>
public record ResponseTimesResponse
{
    /// <summary>Start of the period (UTC).</summary>
    public DateTime From { get; init; }
    /// <summary>"hour" or "day" (days of the server's default time zone, Europe/Berlin).</summary>
    public string Interval { get; init; } = "";
    /// <summary>False while measuring is switched off in the server configuration.</summary>
    public bool Recording { get; init; }
    /// <summary>False with the in-memory database, which sends no SQL.</summary>
    public bool SqlCounted { get; init; }
    /// <summary>The whole period: everything, or the one endpoint asked for.</summary>
    public ResponseTimeFigures Total { get; init; } = new();
    /// <summary>Every hour or day of the period in order, also the ones without requests.</summary>
    public List<ResponseTimePoint> Points { get; init; } = [];
    /// <summary>Every endpoint called in the period, the slowest (p95) first; not narrowed by method and route.</summary>
    public List<EndpointResponseTimes> Endpoints { get; init; } = [];
}

public record ResponseTimeFigures
{
    public long Requests { get; init; }
    public long ClientErrors { get; init; }
    public long ServerErrors { get; init; }
    /// <summary>Half of the requests were at least this fast (ms); null without requests.</summary>
    public double? P50 { get; init; }
    /// <summary>95 % of the requests were at least this fast (ms); null without requests.</summary>
    public double? P95 { get; init; }
    public double? MaxMs { get; init; }
    /// <summary>SQL commands per request on average.</summary>
    public double? SqlPerRequest { get; init; }
}

public record ResponseTimePoint : ResponseTimeFigures
{
    public DateTime Start { get; init; }
}

public record EndpointResponseTimes : ResponseTimeFigures
{
    public string Method { get; init; } = "";
    /// <summary>Route template without "api/v1/", or "(unknown)" for calls that hit no endpoint.</summary>
    public string Route { get; init; } = "";
}

/// <summary>
/// How an organization uses the app, as counts of completed days. Figures that stem from fewer than
/// <see cref="MinimumPeople"/> people are withheld.
/// </summary>
public record OrganizationUsageResponse
{
    public DateOnly From { get; init; }
    /// <summary>Yesterday (the organization's local time): only completed days are shown.</summary>
    public DateOnly To { get; init; }
    public int Members { get; init; }
    public int MinimumPeople { get; init; }
    /// <summary>The organization has fewer members than <see cref="MinimumPeople"/>: no figures at all.</summary>
    public bool Withheld { get; init; }
    /// <summary>First day with recorded app usage; null when there is none yet.</summary>
    public DateOnly? RecordedSince { get; init; }
    public List<UsageDayResponse> Days { get; init; } = [];
    /// <summary>Time entries by how they were made, over the days whose entry count is shown.</summary>
    public UsageEntrySources Entries { get; init; } = new();
    public int Exports { get; init; }
    public int Requests { get; init; }
    public UsageTerminalScans TerminalScans { get; init; } = new();
    /// <summary>Members with push notifications on at least one device; null = withheld or not recorded yet.</summary>
    public int? PushMembers { get; init; }
}

public record UsageDayResponse
{
    public DateOnly Day { get; init; }
    /// <summary>False for days on which nothing was recorded (before the start, server off).</summary>
    public bool Recorded { get; init; }
    /// <summary>Distinct members who used the app; null = too few to show, or not recorded.</summary>
    public int? ActiveMembers { get; init; }
    /// <summary>Time entries that started on the day; null = from too few people to show.</summary>
    public int? Entries { get; init; }
}

public record UsageEntrySources
{
    public int App { get; init; }
    public int Terminal { get; init; }
    public int Manual { get; init; }
    public int Import { get; init; }
    public int Admin { get; init; }
}

public record UsageTerminalScans
{
    public int Accepted { get; init; }
    public int Repeated { get; init; }
    /// <summary>Unknown or blocked card, or a scan that could not be booked.</summary>
    public int Refused { get; init; }
}
