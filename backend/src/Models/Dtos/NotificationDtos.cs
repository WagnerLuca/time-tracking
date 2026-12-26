namespace TimeTracking.Api.Models.Dtos;

/// <summary>An in-app notification for the current user.</summary>
public record NotificationResponse
{
    public int Id { get; init; }
    public required string Title { get; init; }
    public required string Message { get; init; }
    public required string Type { get; init; }
    public bool IsRead { get; init; }
    public DateTime CreatedAt { get; init; }
    public int? OrganizationId { get; init; }
    /// <summary>Time entry id (FailureEntry, TimerReminder) , request id (RequestAccepted, RequestDeclined) or the affected member's user id (CoreHoursViolation) for deep links.</summary>
    public int? RelatedEntityId { get; init; }
    /// <summary>SettingsChanged: what changed, from what to what (null on notices from before the change history).</summary>
    public List<RuleChangeResponse>? RuleChanges { get; set; }
    [System.Text.Json.Serialization.JsonIgnore]
    public List<int>? RuleChangeIds { get; init; }
}

/// <summary>Number of unread notifications.</summary>
public record UnreadCountResponse
{
    public int Count { get; init; }
}

/// <summary>Number of request notifications marked as seen.</summary>
public record MarkedSeenResponse
{
    public int Marked { get; init; }
}
