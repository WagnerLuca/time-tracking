using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using TimeTracking.Api.Data;
using TimeTracking.Api.Models;
using TimeTracking.Api.Models.Dtos;

namespace TimeTracking.Api.Services;

public interface ICardSetupService
{
    Task<ServiceResult<CardSetupResponse>> GetAsync(string slug, int keyId);
    Task<ServiceResult<CardSetupResponse>> StartAsync(string slug, int keyId);
    Task<ServiceResult> FinishAsync(string slug, int keyId);
    Task<ServiceResult<ApiKeyResponse>> UpdateSettingsAsync(string slug, int keyId, TerminalSettings settings);
    Task<ServiceResult> RestartAsync(string slug, int keyId);

    Task<ServiceResult<TerminalStateResponse>> StateAsync(string? apiKey);
    Task<ServiceResult<TerminalStateResponse>> ReportAsync(string? apiKey, TerminalInfoRequest request);
    Task<ServiceResult<SetupScanResponse>> ScanAsync(string? apiKey, SetupScanRequest request);
}

/// <summary>
/// Card setup mode of one terminal: an admin switches it on, people hold up their cards, every new card gets a
/// number that the terminal and the admin's list both show, and the admin assigns it to a member
/// (<see cref="IApiKeyService.AddCardAsync"/> with the scan's id). Nothing is booked meanwhile: live punches of
/// that terminal are refused in <see cref="ApiKeyService"/>, queued ones from before are booked as usual.
/// The scans are rows of the punch protocol; cards left over stay assignable under the unknown cards.
/// </summary>
public class CardSetupService : ICardSetupService
{
    /// <summary>The mode ends by itself this long after the last new card. Cards that belong to somebody do not count:
    /// people trying to clock in must not keep it going.</summary>
    public static readonly TimeSpan IdleLimit = TimeSpan.FromMinutes(10);
    /// <summary>A terminal asks for its state every few seconds; silent for this long means offline.</summary>
    public static readonly TimeSpan OnlineWindow = TimeSpan.FromSeconds(90);
    /// <summary>A restart the terminal has not heard of by then is forgotten: nobody expects it any more.</summary>
    public static readonly TimeSpan RestartWindow = TimeSpan.FromMinutes(5);
    /// <summary>Contacts are stored at most this often.</summary>
    private static readonly TimeSpan SeenInterval = TimeSpan.FromSeconds(30);

    private readonly TimeTrackingDbContext _context;
    private readonly ILogger<CardSetupService> _logger;

    public CardSetupService(TimeTrackingDbContext context, ILogger<CardSetupService> logger)
    {
        _context = context;
        _logger = logger;
    }

    // ── Admin ──

    public async Task<ServiceResult<CardSetupResponse>> GetAsync(string slug, int keyId)
    {
        var key = await _context.ApiKeys.AsNoTracking().FirstOrDefaultAsync(k => k.Id == keyId && k.Organization.Slug == slug);
        return key == null ? ServiceResult.NotFound<CardSetupResponse>("API key not found") : ServiceResult.Ok(await MapAsync(key));
    }

    /// <summary>Starts the mode; while it is on, only gives it more time, so a second admin joins the same list.</summary>
    public async Task<ServiceResult<CardSetupResponse>> StartAsync(string slug, int keyId)
    {
        await using var transaction = await BeginAsync();
        var key = await FindLockedAsync(slug, keyId);
        if (key == null) return ServiceResult.NotFound<CardSetupResponse>("API key not found");

        var now = DateTime.UtcNow;
        if (!key.IsSettingUpCards(now)) key.CardSetupStartedAt = now;
        key.CardSetupEndsAt = now + IdleLimit;
        await _context.SaveChangesAsync();
        if (transaction != null) await transaction.CommitAsync();
        _logger.LogInformation("Card setup started on terminal key {KeyId} in org {OrgSlug}", keyId, slug);
        return ServiceResult.Ok(await MapAsync(key));
    }

    public async Task<ServiceResult> FinishAsync(string slug, int keyId)
    {
        await using var transaction = await BeginAsync();
        var key = await FindLockedAsync(slug, keyId);
        if (key == null) return ServiceResult.NotFound("API key not found");

        var now = DateTime.UtcNow;
        if (key.IsSettingUpCards(now))
        {
            key.CardSetupEndsAt = now;
            await _context.SaveChangesAsync();
            _logger.LogInformation("Card setup finished on terminal key {KeyId} in org {OrgSlug}", keyId, slug);
        }
        if (transaction != null) await transaction.CommitAsync();
        return ServiceResult.Ok();
    }

    /// <summary>Replaces the terminal's settings; it asks every few seconds and applies them then.</summary>
    public async Task<ServiceResult<ApiKeyResponse>> UpdateSettingsAsync(string slug, int keyId, TerminalSettings settings)
    {
        if (!settings.IsValid()) return ServiceResult.BadRequest<ApiKeyResponse>("These terminal settings are out of range.");
        var key = await _context.ApiKeys.FirstOrDefaultAsync(k => k.Id == keyId && k.Organization.Slug == slug);
        if (key == null) return ServiceResult.NotFound<ApiKeyResponse>("API key not found");

        key.Settings = JsonSerializer.Serialize(settings);
        await _context.SaveChangesAsync();
        _logger.LogInformation("Settings of terminal key {KeyId} in org {OrgSlug} changed", keyId, slug);
        return ServiceResult.Ok(ApiKeyService.MapKey(key));
    }

    public async Task<ServiceResult> RestartAsync(string slug, int keyId)
    {
        var key = await _context.ApiKeys.FirstOrDefaultAsync(k => k.Id == keyId && k.Organization.Slug == slug);
        if (key == null) return ServiceResult.NotFound("API key not found");
        var now = DateTime.UtcNow;
        if (!(key.LastSeenAt >= now - OnlineWindow)) return ServiceResult.Conflict("The terminal is not connected.");

        key.RestartRequestedAt = now;
        await _context.SaveChangesAsync();
        _logger.LogInformation("Restart of terminal key {KeyId} in org {OrgSlug} requested", keyId, slug);
        return ServiceResult.Ok();
    }

    // ── Terminal ──

    /// <summary>What the terminal should be doing. Asked every few seconds, so it also tells that the terminal is online.</summary>
    public async Task<ServiceResult<TerminalStateResponse>> StateAsync(string? apiKey)
    {
        var key = await ApiKeyService.FindKeyAsync(_context, apiKey);
        if (key == null) return InvalidKey<TerminalStateResponse>(apiKey);

        var now = DateTime.UtcNow;
        var setup = key.IsSettingUpCards(now);
        // At once when the terminal learns about the mode: the admin waits for "ready"
        if (key.LastSeenAt == null || now - key.LastSeenAt >= SeenInterval || (setup && key.LastSeenAt < key.CardSetupStartedAt))
        {
            key.LastSeenAt = now;
            await _context.SaveChangesAsync();
        }
        return ServiceResult.Ok(State(key, now));
    }

    /// <summary>The terminal tells about itself (firmware, address, …) and gets the same answer as from <see cref="StateAsync"/>.</summary>
    public async Task<ServiceResult<TerminalStateResponse>> ReportAsync(string? apiKey, TerminalInfoRequest request)
    {
        var key = await ApiKeyService.FindKeyAsync(_context, apiKey);
        if (key == null) return InvalidKey<TerminalStateResponse>(apiKey);

        var now = DateTime.UtcNow;
        key.LastSeenAt = now;
        key.Info = JsonSerializer.Serialize(new TerminalInfoResponse
        {
            ReportedAt = now,
            Device = Clean(request.Device),
            FirmwareVersion = Clean(request.FirmwareVersion),
            FirmwareBuiltAt = request.FirmwareBuiltAt?.ToUniversalTime(),
            IpAddress = Clean(request.IpAddress),
            MacAddress = Clean(request.MacAddress),
            WifiName = Clean(request.WifiName),
            WifiSignal = request.WifiSignal,
            StartedAt = request.UptimeSeconds is int uptime ? now.AddSeconds(-uptime) : null,
            RestartReason = Clean(request.RestartReason),
            WaitingScans = request.WaitingScans,
            ReaderOk = request.ReaderOk,
            RemoteSettings = request.RemoteSettings
        });
        await _context.SaveChangesAsync();
        return ServiceResult.Ok(State(key, now));
    }

    /// <summary>A card held up in setup mode. Safe to repeat: the same card keeps its number.</summary>
    public async Task<ServiceResult<SetupScanResponse>> ScanAsync(string? apiKey, SetupScanRequest request)
    {
        await using var transaction = await BeginAsync();
        var key = await ApiKeyService.FindKeyAsync(_context, apiKey);
        if (key == null || !await LockAsync(key)) return InvalidKey<SetupScanResponse>(apiKey);

        var now = DateTime.UtcNow;
        if (!key.IsSettingUpCards(now))
            return ServiceResult.Conflict<SetupScanResponse>("This terminal is not setting up cards.");
        var normalized = CardIds.Normalize(request.BadgeId);
        if (normalized.Length == 0)
            return ServiceResult.BadRequest<SetupScanResponse>("Enter a card ID or pick a scanned card.");

        var hash = CardIds.Hash(normalized);
        var card = await _context.BadgeCards.AsNoTracking()
            .FirstOrDefaultAsync(c => c.OrganizationId == key.OrganizationId && c.CardHash == hash);
        var session = Session(key);
        var number = await session.Where(p => p.CardHash == hash).Select(p => p.SetupNumber).FirstOrDefaultAsync();
        var seen = number != null || await session.AnyAsync(p => p.CardHash == hash);
        key.LastUsedAt = key.LastSeenAt = now;
        if (!seen)
        {
            if (card == null)
            {
                number = (await session.MaxAsync(p => p.SetupNumber) ?? 0) + 1;
                key.CardSetupEndsAt = now + IdleLimit;
            }
            _context.TerminalPunches.Add(new TerminalPunch
            {
                OrganizationId = key.OrganizationId,
                ApiKeyId = key.Id,
                BadgeCardId = card?.Id,
                UserId = card?.UserId,
                CardHash = hash,
                CardHint = CardIds.Hint(normalized),
                Result = PunchResult.CardSetup,
                SetupNumber = number,
                ScannedAt = now,
                ReceivedAt = now
            });
        }
        await _context.SaveChangesAsync();
        if (transaction != null) await transaction.CommitAsync();
        return ServiceResult.Ok(new SetupScanResponse { Number = number, AlreadyAssigned = card != null });
    }

    // ── Helpers ──

    private static TerminalStateResponse State(ApiKey key, DateTime now) => new()
    {
        CardSetup = key.IsSettingUpCards(now),
        Settings = SettingsOf(key),
        RestartId = key.RestartRequestedAt is { } asked && now - asked < RestartWindow
            ? new DateTimeOffset(DateTime.SpecifyKind(asked, DateTimeKind.Utc)).ToUnixTimeSeconds() : null
    };

    internal static TerminalSettings SettingsOf(ApiKey key) =>
        key.Settings == null ? new() : JsonSerializer.Deserialize<TerminalSettings>(key.Settings)!;

    /// <summary>The scans of the key's latest setup, also after it ended.</summary>
    private IQueryable<TerminalPunch> Session(ApiKey key) => _context.TerminalPunches.AsNoTracking()
        .Where(p => p.ApiKeyId == key.Id && p.Result == PunchResult.CardSetup && p.ReceivedAt >= key.CardSetupStartedAt);

    private async Task<CardSetupResponse> MapAsync(ApiKey key)
    {
        var cards = key.CardSetupStartedAt == null ? [] : await Session(key)
            .OrderByDescending(p => p.Id)
            .Select(p => new
            {
                p.Id, p.SetupNumber, p.CardHint, p.ScannedAt,
                Card = _context.BadgeCards.Where(c => c.OrganizationId == p.OrganizationId && c.CardHash == p.CardHash)
                    .Select(c => new { c.UserId, c.User.FirstName, c.User.LastName }).FirstOrDefault()
            })
            .ToListAsync();
        var now = DateTime.UtcNow;
        return new CardSetupResponse
        {
            Active = key.IsSettingUpCards(now),
            StartedAt = key.CardSetupStartedAt,
            EndsAt = key.CardSetupEndsAt,
            TerminalReady = key.IsSettingUpCards(now) && key.LastSeenAt >= key.CardSetupStartedAt,
            Cards = cards.Select(c => new SetupCardResponse
            {
                PunchId = c.Id,
                Number = c.SetupNumber,
                CardHint = c.CardHint,
                ScannedAt = c.ScannedAt,
                UserId = c.Card?.UserId,
                MemberName = c.Card == null ? null : $"{c.Card.FirstName} {c.Card.LastName}"
            }).ToList()
        };
    }

    private async Task<Microsoft.EntityFrameworkCore.Storage.IDbContextTransaction?> BeginAsync() =>
        _context.Database.IsRelational() ? await _context.Database.BeginTransactionAsync() : null;

    private async Task<ApiKey?> FindLockedAsync(string slug, int keyId)
    {
        var key = await _context.ApiKeys.FirstOrDefaultAsync(k => k.Id == keyId && k.Organization.Slug == slug);
        return key != null && await LockAsync(key) ? key : null;
    }

    /// <summary>One at a time per terminal (the punches' lock), so numbers stay unique and "finish" is not undone by a scan.
    /// False when the key was revoked meanwhile.</summary>
    private async Task<bool> LockAsync(ApiKey key)
    {
        await ApiKeyService.LockTerminalAsync(_context, key.Id);
        await _context.Entry(key).ReloadAsync();
        return _context.Entry(key).State != EntityState.Detached;
    }

    private static string? Clean(string? text) => string.IsNullOrWhiteSpace(text) ? null : text.Trim();

    private static ServiceResult<T> InvalidKey<T>(string? apiKey) =>
        ServiceResult.Unauthorized<T>(string.IsNullOrWhiteSpace(apiKey) ? "Missing API key." : "Invalid API key.");
}
