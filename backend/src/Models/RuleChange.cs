namespace TimeTracking.Api.Models;

/// <summary>
/// One changed rule of an organization or group: who, when, from what to what. Written by
/// <see cref="Services.RuleHistory"/> in the same save as the change; there is no way to edit or delete a row.
/// </summary>
public class RuleChange
{
    public const int ValueMaxLength = 500;

    public int Id { get; set; }
    public int OrganizationId { get; set; }
    public DateTime At { get; set; }
    public int? ChangedByUserId { get; set; }

    /// <summary>The group whose rule changed; null = the whole organization. No foreign key: the history outlives the group.</summary>
    public int? GroupId { get; set; }
    /// <summary>The group's name at that time.</summary>
    public string? GroupName { get; set; }

    /// <summary>Which rule (see <see cref="Services.RuleHistory"/>), e.g. "absenceSelfServiceMode" or "holiday".</summary>
    public required string Key { get; set; }
    /// <summary>Machine-readable; null = inherited (group), none (region, cap) or not there yet (a new holiday or pause rule).</summary>
    public string? OldValue { get; set; }
    public string? NewValue { get; set; }

    /// <summary>Changes something in members' everyday work: they are notified and it shows under the recent changes.</summary>
    public bool Relevant { get; set; }

    public Organization Organization { get; set; } = null!;
    public User? ChangedByUser { get; set; }
}
