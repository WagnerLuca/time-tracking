namespace TimeTracking.Api.Models;

/// <summary>
/// Organization-scoped API key for unattended devices such as an RFID terminal.
/// A key can only punch members of its organization in/out by card
/// (<see cref="BadgeCard"/>); it grants no other API access. Its name is the terminal name
/// shown in the punch protocol and on entries.
/// Only the SHA-256 hash is stored — the plaintext is shown once on creation.
/// </summary>
public class ApiKey
{
    public int Id { get; set; }
    public int OrganizationId { get; set; }
    public required string Name { get; set; }
    /// <summary>First characters of the key, so admins can tell keys apart.</summary>
    public required string KeyPrefix { get; set; }
    /// <summary>Hex-encoded SHA-256 of the full key.</summary>
    public required string KeyHash { get; set; }
    public int CreatedByUserId { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? LastUsedAt { get; set; }
    /// <summary>Last contact of the terminal, scan or not (stored about every 30 seconds).</summary>
    public DateTime? LastSeenAt { get; set; }
    /// <summary>What the terminal last told about itself: a <see cref="Dtos.TerminalInfoResponse"/> as JSON. For display only.</summary>
    public string? Info { get; set; }
    /// <summary>What admins set for this terminal: <see cref="Dtos.TerminalSettings"/> as JSON; null = its defaults.</summary>
    public string? Settings { get; set; }
    /// <summary>An admin asked for a restart; the terminal hears of it for a few minutes only.</summary>
    public DateTime? RestartRequestedAt { get; set; }

    /// <summary>Start of the latest card setup (<see cref="Services.CardSetupService"/>); stays after its end, for the list of its cards.</summary>
    public DateTime? CardSetupStartedAt { get; set; }
    /// <summary>When the card setup ends by itself, or ended.</summary>
    public DateTime? CardSetupEndsAt { get; set; }

    public Organization Organization { get; set; } = null!;

    public bool IsSettingUpCards(DateTime nowUtc) => CardSetupStartedAt != null && CardSetupEndsAt > nowUtc;
}
