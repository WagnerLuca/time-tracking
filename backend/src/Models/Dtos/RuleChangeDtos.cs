namespace TimeTracking.Api.Models.Dtos;

/// <summary>One changed rule: who, when, from what to what (machine-readable values, null = inherited / none).</summary>
public record RuleChangeResponse
{
    public int Id { get; init; }
    public DateTime At { get; init; }
    /// <summary>Null when the account no longer exists.</summary>
    public string? ChangedBy { get; init; }
    /// <summary>The group whose rule changed; null = the whole organization.</summary>
    public int? GroupId { get; init; }
    public string? GroupName { get; init; }
    public required string Key { get; init; }
    public string? OldValue { get; init; }
    public string? NewValue { get; init; }
}

public record RuleChangesResponse
{
    public required List<RuleChangeResponse> Items { get; init; }
    /// <summary>Older changes exist: ask again with <c>before</c> = the last item's id.</summary>
    public bool HasMore { get; init; }
}
