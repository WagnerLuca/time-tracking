using System.ComponentModel.DataAnnotations;

namespace TimeTracking.Api.Models.Dtos;

/// <summary>An organization API key (terminal key); never includes the secret.</summary>
public record ApiKeyResponse
{
    public int Id { get; init; }
    public required string Name { get; init; }
    public required string KeyPrefix { get; init; }
    public DateTime CreatedAt { get; init; }
    public DateTime? LastUsedAt { get; init; }
    /// <summary>Last contact of the terminal, scan or not.</summary>
    public DateTime? LastSeenAt { get; init; }
    /// <summary>The terminal was in contact within the last 90 seconds. Only terminals that ask for their state are ever online for long.</summary>
    public bool IsOnline { get; init; }
    public bool CardSetupActive { get; init; }
    /// <summary>What the terminal last told about itself; null for devices that never did.</summary>
    public TerminalInfoResponse? Info { get; init; }
    public TerminalSettings Settings { get; init; } = new();
}

/// <summary>What admins set for one terminal. The defaults are what a terminal does on its own.</summary>
public record TerminalSettings
{
    /// <summary>Display brightness in percent, 10 to 100.</summary>
    public int Brightness { get; init; } = 100;
    /// <summary>Brightness while nobody uses it, 0 (off) up to <see cref="Brightness"/>.</summary>
    public int DimmedBrightness { get; init; } = 30;
    /// <summary>Dim after this many seconds without use, 10 to 3600; 0 = never.</summary>
    public int DimAfterSeconds { get; init; } = 60;
    public bool Sound { get; init; } = true;
    /// <summary>"de" or "en": the display returns to it a minute after somebody switched. Null = stays as chosen on the terminal.</summary>
    public string? Language { get; init; }
    /// <summary>The card reader looks for a card every so many milliseconds, 250 to 5000 (firmware 0.6.0 or later).</summary>
    public int CardCheckMs { get; init; } = 250;

    public bool IsValid() => Brightness is >= 10 and <= 100 && DimmedBrightness >= 0 && DimmedBrightness <= Brightness
        && DimAfterSeconds is 0 or (>= 10 and <= 3600) && Language is null or "de" or "en"
        && CardCheckMs is >= 250 and <= 5000;
}

/// <summary>What a terminal tells about itself, for the admins. Everything is optional.</summary>
public record TerminalInfoRequest
{
    /// <summary>The name built into the firmware, not the key's name.</summary>
    [MaxLength(50)]
    public string? Device { get; init; }
    [MaxLength(50)]
    public string? FirmwareVersion { get; init; }
    /// <summary>When the firmware was built (UTC).</summary>
    public DateTime? FirmwareBuiltAt { get; init; }
    [MaxLength(45)]
    public string? IpAddress { get; init; }
    [MaxLength(20)]
    public string? MacAddress { get; init; }
    /// <summary>Name of the Wi-Fi network; empty on a cable.</summary>
    [MaxLength(32)]
    public string? WifiName { get; init; }
    /// <summary>Wi-Fi signal in dBm, e.g. -61.</summary>
    [Range(-127, 0)]
    public int? WifiSignal { get; init; }
    [Range(0, int.MaxValue)]
    public int? UptimeSeconds { get; init; }
    /// <summary>Why it last started: PowerOn, Brownout, Crash, Software or Other.</summary>
    [MaxLength(20)]
    public string? RestartReason { get; init; }
    /// <summary>Scans on the device that are not sent yet.</summary>
    [Range(0, int.MaxValue)]
    public int? WaitingScans { get; init; }
    /// <summary>False when the card reader does not answer.</summary>
    public bool? ReaderOk { get; init; }
    /// <summary>True when the firmware applies <see cref="TerminalSettings"/> and restarts on request.</summary>
    public bool? RemoteSettings { get; init; }
}

/// <summary>What a terminal last told about itself (<see cref="TerminalInfoRequest"/>).</summary>
public record TerminalInfoResponse
{
    public DateTime ReportedAt { get; init; }
    public string? Device { get; init; }
    public string? FirmwareVersion { get; init; }
    public DateTime? FirmwareBuiltAt { get; init; }
    public string? IpAddress { get; init; }
    public string? MacAddress { get; init; }
    public string? WifiName { get; init; }
    /// <summary>dBm</summary>
    public int? WifiSignal { get; init; }
    /// <summary>When the terminal last started.</summary>
    public DateTime? StartedAt { get; init; }
    /// <summary>PowerOn, Brownout, Crash, Software or Other.</summary>
    public string? RestartReason { get; init; }
    public int? WaitingScans { get; init; }
    public bool? ReaderOk { get; init; }
    /// <summary>True when the firmware applies <see cref="TerminalSettings"/> and restarts on request.</summary>
    public bool? RemoteSettings { get; init; }
}

/// <summary>Card setup mode of a terminal, with the cards of its latest setup (also after it ended).</summary>
public record CardSetupResponse
{
    public bool Active { get; init; }
    public DateTime? StartedAt { get; init; }
    /// <summary>When it ends by itself (10 minutes after the last new card), or ended.</summary>
    public DateTime? EndsAt { get; init; }
    /// <summary>The terminal has heard of the mode and shows it.</summary>
    public bool TerminalReady { get; init; }
    /// <summary>Newest first.</summary>
    public required List<SetupCardResponse> Cards { get; init; }
}

/// <summary>A card held up in card setup mode.</summary>
public record SetupCardResponse
{
    /// <summary>Pass it as <c>fromPunchId</c> to assign the card.</summary>
    public long PunchId { get; init; }
    /// <summary>The number the terminal showed; null for a card that already belonged to somebody.</summary>
    public int? Number { get; init; }
    public required string CardHint { get; init; }
    public DateTime ScannedAt { get; init; }
    /// <summary>Who holds the card now; null while it is not assigned.</summary>
    public int? UserId { get; init; }
    public string? MemberName { get; init; }
}

/// <summary>What a terminal should be doing.</summary>
public record TerminalStateResponse
{
    /// <summary>Show the card setup screen and send cards to <c>terminal/card-setup</c>.</summary>
    public bool CardSetup { get; init; }
    public required TerminalSettings Settings { get; init; }
    /// <summary>Restart once for every new value; null = no restart asked for.</summary>
    public long? RestartId { get; init; }
}

/// <summary>A card held up at a terminal in card setup mode.</summary>
public record SetupScanRequest
{
    [Required, MaxLength(100)]
    public required string BadgeId { get; init; }
}

/// <summary>What the terminal shows for a card held up in card setup mode.</summary>
public record SetupScanResponse
{
    /// <summary>The card's number in the admin's list; null when it already belonged to somebody.</summary>
    public int? Number { get; init; }
    public bool AlreadyAssigned { get; init; }
}

/// <summary>Returned once when a key is created — the only time the plaintext key is visible.</summary>
public record CreatedApiKeyResponse : ApiKeyResponse
{
    public required string Key { get; init; }
}

/// <summary>Request payload for creating an organization API key.</summary>
public record CreateApiKeyRequest
{
    [Required, MaxLength(100)]
    public required string Name { get; init; }
}

/// <summary>Rename a key (its name is the terminal name in the punch protocol and on entries).</summary>
public record UpdateApiKeyRequest
{
    [Required, MaxLength(100)]
    public required string Name { get; init; }
}

/// <summary>A card scan from a terminal.</summary>
public record PunchRequest
{
    /// <summary>The card value (UID or a value derived from the card's secret); treated as opaque.</summary>
    [Required, MaxLength(100)]
    public required string BadgeId { get; init; }

    /// <summary>
    /// When the card was scanned (UTC), for scans a terminal queued while offline. Accepted from
    /// 72 hours ago to 2 minutes ahead; must not be before the member's last accepted punch.
    /// Without it the arrival time counts.
    /// </summary>
    public DateTime? ScannedAt { get; init; }

    /// <summary>The terminal's id for this scan, unique per key: a replay returns the stored result.</summary>
    [MaxLength(64)]
    public string? ClientPunchId { get; init; }
}

/// <summary>Outcome of a card scan.</summary>
public record PunchResponse
{
    /// <summary>"Started", "Stopped" or "ClosedFailure" (a queued scan closed an auto-stopped entry).</summary>
    public required string Action { get; init; }
    /// <summary>True when this was a second scan within a minute: nothing changed, this is the previous result.</summary>
    public bool Repeated { get; init; }
    public required string FirstName { get; init; }
    public required string LastName { get; init; }
    public required TimeEntryResponse Entry { get; init; }
}

/// <summary>A member's terminal card. The card value itself is never returned, only its last characters.</summary>
public record BadgeCardResponse
{
    public int Id { get; init; }
    public int UserId { get; init; }
    public required string CardHint { get; init; }
    public string? Label { get; init; }
    public bool IsBlocked { get; init; }
    public DateTime CreatedAt { get; init; }
    public DateTime? LastUsedAt { get; init; }
}

/// <summary>Add a card to a member: typed in (<see cref="CardId"/>) or adopted from an unknown or card setup scan (<see cref="FromPunchId"/>).</summary>
public record AddBadgeCardRequest
{
    [MaxLength(100)]
    public string? CardId { get; init; }
    public long? FromPunchId { get; init; }
    [MaxLength(100)]
    public string? Label { get; init; }
}

/// <summary>Change a card's label or block/unblock it; unset fields stay.</summary>
public record UpdateBadgeCardRequest
{
    [MaxLength(100)]
    public string? Label { get; init; }
    public bool? IsBlocked { get; init; }
}

/// <summary>A card a terminal scanned recently that belongs to nobody (grouped per card).</summary>
public record UnknownCardResponse
{
    /// <summary>The latest scan of the card; pass it as <c>fromPunchId</c> to assign the card.</summary>
    public long PunchId { get; init; }
    public required string CardHint { get; init; }
    public string? TerminalName { get; init; }
    public DateTime LastSeenAt { get; init; }
    public int Count { get; init; }
}

/// <summary>One row of the punch protocol.</summary>
public record TerminalPunchResponse
{
    public long Id { get; init; }
    public DateTime ScannedAt { get; init; }
    public DateTime ReceivedAt { get; init; }
    /// <summary>Started, Stopped, ClosedFailure, Repeated, UnknownCard, Blocked, Rejected or CardSetup.</summary>
    public required string Result { get; init; }
    /// <summary>Why a Rejected scan was refused: the error code the terminal got (e.g. terminal.outOfOrder); null for scans refused before codes were stored.</summary>
    public string? Code { get; init; }
    public string? TerminalName { get; init; }
    public required string CardHint { get; init; }
    public string? CardLabel { get; init; }
    public int? UserId { get; init; }
    public string? MemberName { get; init; }
    public int? TimeEntryId { get; init; }
}
