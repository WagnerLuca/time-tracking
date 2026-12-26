using System.Globalization;
using Microsoft.EntityFrameworkCore;
using TimeTracking.Api.Data;
using TimeTracking.Api.Models;
using TimeTracking.Api.Models.Dtos;

namespace TimeTracking.Api.Services;

/// <summary>
/// The change history of an organization's rules. <c>TimeTrackingDbContext.SaveChangesAsync</c> calls <see cref="CollectAsync"/>
/// for every save a signed-in user makes: each changed setting of the organization or a group, pause rule, company holiday,
/// Betriebsurlaub and absence type becomes a <see cref="RuleChange"/> in the same save, so no endpoint needs code of its own.
/// Afterwards <see cref="NotifyAsync"/> tells exactly the members for whom a <see cref="RuleChange.Relevant"/> rule is now
/// different (an organization rule their group overrides is not); everything else is only in the history.
/// A new rule belongs into <see cref="Values(Organization)"/> or <see cref="Values(Group)"/>.
/// </summary>
public static class RuleHistory
{
    public const string NotificationType = "SettingsChanged";
    public const string ParentGroup = "parentGroup", Holiday = "holiday", CompanyLeave = "companyLeave", PauseRule = "pauseRule",
        AbsenceType = "absenceType", HolidayRegion = "holidayRegion";

    /// <summary>Several changes by one admin within this time are one notice (while it is unread).</summary>
    private static readonly TimeSpan MergeWindow = TimeSpan.FromMinutes(10);

    /// <summary>Rules a member can have a value of their own for (organization default combined with their groups).</summary>
    private static readonly string[] PersonalKeys =
    [
        "editPastEntriesMode", "editPauseMode", "workScheduleChangeMode", "absenceSelfServiceMode",
        "coreHours", "coreHoursTolerance", "visibilityInGroups", "visibilityOutsideGroups", "groupAdminCanViewAllTimeEntries"
    ];

    /// <summary>Organization-wide rules members notice in everyday work.</summary>
    private static readonly string[] SharedKeys =
    [
        "autoPauseEnabled", "memberTimeEntryVisibility", "require2fa", "vacationCarryOver", "vacationCarryOverMaxDays",
        HolidayRegion, "businessDayEnd", "timeZone"
    ];

    /// <summary>Technical settings only org admins see, also in the history.</summary>
    public static readonly string[] AdminOnlyKeys =
        ["defaultVacationDays", "terminalDoubleScanSeconds", "terminalOfflineHours", "terminalUnknownCardLimit"];

    /// <summary>Rules there are several of: a null old value is a new one, not "inherited".</summary>
    private static readonly string[] ListKeys = [Holiday, CompanyLeave, PauseRule, AbsenceType];

    // ── Values ──

    private static string Bool(bool b) => b ? "true" : "false";
    private static string? Bool(bool? b) => b is { } v ? Bool(v) : null;
    private static string Number(double d) => d.ToString(CultureInfo.InvariantCulture);
    private static string Time(TimeOnly t) => t.ToString("HH:mm", CultureInfo.InvariantCulture);
    private static string Day(DateOnly d) => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    /// <summary>"+Email,-Vacation": allowed and denied kinds; a kind that is missing is hidden (organization) or inherited (group).</summary>
    private static string Visibility(MemberInfo allow, MemberInfo deny = MemberInfo.None) =>
        string.Join(',', MemberVisibility.Kinds.Where(k => (allow | deny).HasFlag(k)).Select(k => (allow.HasFlag(k) ? "+" : "-") + k));

    private static Dictionary<string, string?> Values(Organization o) => new()
    {
        ["autoPauseEnabled"] = Bool(o.AutoPauseEnabled),
        ["editPastEntriesMode"] = o.EditPastEntriesMode.ToString(),
        ["editPauseMode"] = o.EditPauseMode.ToString(),
        ["csvImportMode"] = o.CsvImportMode.ToString(),
        ["workScheduleChangeMode"] = o.WorkScheduleChangeMode.ToString(),
        ["initialOvertimeMode"] = o.InitialOvertimeMode.ToString(),
        ["absenceSelfServiceMode"] = o.AbsenceSelfServiceMode.ToString(),
        ["joinPolicy"] = o.JoinPolicy.ToString(),
        ["require2fa"] = Bool(o.Require2fa),
        ["memberTimeEntryVisibility"] = Bool(o.MemberTimeEntryVisibility),
        ["visibilityInGroups"] = Visibility(o.VisibleInGroups),
        ["visibilityOutsideGroups"] = Visibility(o.VisibleOutsideGroups),
        ["defaultVacationDays"] = Number(o.DefaultVacationDays),
        ["vacationCarryOver"] = o.VacationCarryOverMode == VacationCarryOverMode.UntilDate
            ? $"UntilDate:{o.VacationCarryOverExpiryMonth:00}-{o.VacationCarryOverExpiryDay:00}" : o.VacationCarryOverMode.ToString(),
        ["vacationCarryOverMaxDays"] = o.VacationCarryOverMaxDays is { } max ? Number(max) : null,
        ["vacationCarryOverSince"] = o.VacationCarryOverSince.ToString(CultureInfo.InvariantCulture),
        [HolidayRegion] = o.HolidayRegion,
        ["businessDayEnd"] = Time(o.BusinessDayEnd),
        ["timeZone"] = o.TimeZone,
        ["coreHours"] = o.CoreHoursEnabled ? $"{Time(o.CoreHoursStart)}-{Time(o.CoreHoursEnd)}" : "Off",
        ["coreHoursTolerance"] = o.CoreHoursToleranceMinutes.ToString(CultureInfo.InvariantCulture),
        ["terminalDoubleScanSeconds"] = o.TerminalDoubleScanSeconds.ToString(CultureInfo.InvariantCulture),
        ["terminalOfflineHours"] = o.TerminalOfflineHours.ToString(CultureInfo.InvariantCulture),
        ["terminalUnknownCardLimit"] = o.TerminalUnknownCardLimit.ToString(CultureInfo.InvariantCulture)
    };

    private static Dictionary<string, string?> Values(Group g) => new()
    {
        ["editPastEntriesMode"] = g.EditPastEntriesMode?.ToString(),
        ["editPauseMode"] = g.EditPauseMode?.ToString(),
        ["csvImportMode"] = g.CsvImportMode?.ToString(),
        ["workScheduleChangeMode"] = g.WorkScheduleChangeMode?.ToString(),
        ["initialOvertimeMode"] = g.InitialOvertimeMode?.ToString(),
        ["absenceSelfServiceMode"] = g.AbsenceSelfServiceMode?.ToString(),
        ["visibilityInGroups"] = Visibility(g.VisibilityAllowInGroups, g.VisibilityDenyInGroups),
        ["visibilityOutsideGroups"] = Visibility(g.VisibilityAllowOutsideGroups, g.VisibilityDenyOutsideGroups),
        [HolidayRegion] = g.HolidayRegion,
        ["coreHours"] = g.CoreHoursMode switch
        {
            CoreHoursMode.Own when g is { CoreHoursStart: { } s, CoreHoursEnd: { } e } => $"{Time(s)}-{Time(e)}",
            null => null,
            _ => "Off"
        },
        ["coreHoursTolerance"] = g.CoreHoursToleranceMinutes?.ToString(CultureInfo.InvariantCulture),
        ["groupAdminCanApproveAbsences"] = Bool(g.GroupAdminCanApproveAbsences),
        ["groupAdminCanApproveTimeEdits"] = Bool(g.GroupAdminCanApproveTimeEdits),
        ["groupAdminCanApproveScheduleChanges"] = Bool(g.GroupAdminCanApproveScheduleChanges),
        ["groupAdminCanManageMembers"] = Bool(g.GroupAdminCanManageMembers),
        ["groupAdminCanViewAllTimeEntries"] = Bool(g.GroupAdminCanViewAllTimeEntries),
        ["groupAdminCanExportData"] = Bool(g.GroupAdminCanExportData)
    };

    /// <summary>"2026-12-24|half|yearly|Name" (the name last: it may hold any character).</summary>
    private static string Value(Holiday h) => $"{Day(h.Date)}|{(h.IsHalfDay ? "half" : "")}|{(h.IsRecurring ? "yearly" : "")}|{h.Name}";
    private static string Value(CompanyLeave l) => $"{Day(l.From)}|{Day(l.To)}|{l.Name}";
    private static string Value(PauseRule r) => $"{Number(r.MinHours)}|{r.PauseMinutes}";
    private static string Credit(AbsenceTypeDefinition a) => $"{a.CreditMode}|{(a.CountsAsVacation ? "vacation" : "")}";
    private static string Value(AbsenceTypeDefinition a) => $"{Credit(a)}|{a.Name}";

    // ── Before the save ──

    internal sealed record Pending(int OrgId, int ActorId, List<RuleChange> Rows, Organization OrgBefore, GroupTree TreeBefore);

    /// <summary>Adds the history rows of this save to the context; null when it changes no rule.</summary>
    internal static async Task<List<Pending>?> CollectAsync(TimeTrackingDbContext db, int actorId, CancellationToken ct)
    {
        // (organization, group, rule, old, new, a day it still matters on (null = always), relevant)
        var found = new List<(int Org, int? Group, string Key, string? Old, string? New, DateOnly? LastDay, bool Relevant)>();
        var orgs = new Dictionary<int, Organization>();

        void Diff(int org, int? group, Dictionary<string, string?> before, Dictionary<string, string?> after)
        {
            foreach (var (key, value) in after)
                if (before[key] != value)
                    found.Add((org, group, key, before[key], value, null, PersonalKeys.Contains(key) || SharedKeys.Contains(key)));
        }
        void Row<T>(T entity, T? original, EntityState state, int org, int? group, string key, Func<T, string> value,
            Func<T, DateOnly?>? lastDay, bool relevant) where T : class
        {
            var old = state == EntityState.Added ? null : value(original!);
            var now = state == EntityState.Deleted ? null : value(entity);
            if (old == now) return;
            // An edit matters as long as either version does
            DateOnly? last = lastDay == null ? null
                : new[] { state == EntityState.Added ? null : lastDay(original!), state == EntityState.Deleted ? null : lastDay(entity) }.Max();
            found.Add((org, group, key, old, now, last, relevant));
        }

        foreach (var entry in db.ChangeTracker.Entries().ToList())
        {
            if (entry.State is not (EntityState.Added or EntityState.Modified or EntityState.Deleted)) continue;
            T? Original<T>() where T : class => entry.State == EntityState.Added ? null : (T)entry.OriginalValues.ToObject();
            switch (entry.Entity)
            {
                case Organization o when entry.State == EntityState.Modified:
                    var orgBefore = Original<Organization>()!;
                    orgs[o.Id] = orgBefore;
                    Diff(o.Id, null, Values(orgBefore), Values(o));
                    break;
                case Group g when entry.State == EntityState.Modified:
                    var was = Original<Group>()!;
                    if (!was.IsActive) break;
                    // A deleted group's rules end
                    Diff(g.OrganizationId, g.Id, Values(was), Values(g.IsActive ? g : new Group { Name = g.Name }));
                    if (g.IsActive && was.ParentGroupId != g.ParentGroupId)
                        found.Add((g.OrganizationId, g.Id, ParentGroup, was.ParentGroupId?.ToString(), g.ParentGroupId?.ToString(), null, true));
                    break;
                case Holiday h:
                    Row(h, Original<Holiday>(), entry.State, h.OrganizationId, h.GroupId, Holiday, Value,
                        x => x.IsRecurring ? DateOnly.MaxValue : x.Date, true);
                    break;
                case CompanyLeave l:
                    Row(l, Original<CompanyLeave>(), entry.State, l.OrganizationId, l.GroupId, CompanyLeave, Value, x => x.To, true);
                    break;
                case PauseRule p:
                    Row(p, Original<PauseRule>(), entry.State, p.OrganizationId, null, PauseRule, Value, null, true);
                    break;
                case AbsenceTypeDefinition a:
                    var before = Original<AbsenceTypeDefinition>();
                    if (before is { IsActive: false }) break;
                    var state = entry.State == EntityState.Modified && !a.IsActive ? EntityState.Deleted : entry.State;
                    // Only what a day of this type counts for matters to members; new, renamed and removed types do not
                    Row(a, before, state, a.OrganizationId, null, AbsenceType, Value, null,
                        state == EntityState.Modified && Credit(before!) != Credit(a));
                    break;
            }
        }
        if (found.Count == 0) return null;

        var now = DateTime.UtcNow;
        var result = new List<Pending>();
        foreach (var byOrg in found.GroupBy(f => f.Org))
        {
            var tree = await GroupTree.LoadAsync(db, byOrg.Key, ct);   // as stored, i.e. before this save
            var stored = orgs.GetValueOrDefault(byOrg.Key)
                ?? await db.Organizations.AsNoTracking().FirstOrDefaultAsync(o => o.Id == byOrg.Key, ct);
            if (stored == null) continue;
            var today = OrgClock.For(stored).Today(now);
            string? GroupName(string? id) => id == null ? null : tree.Find(int.Parse(id, CultureInfo.InvariantCulture))?.Name;
            var rows = byOrg.Select(f => new RuleChange
            {
                OrganizationId = f.Org,
                At = now,
                ChangedByUserId = actorId,
                GroupId = f.Group,
                GroupName = f.Group is { } id ? tree.Find(id)?.Name : null,
                Key = f.Key,
                OldValue = f.Key == ParentGroup ? GroupName(f.Old) : f.Old,
                NewValue = f.Key == ParentGroup ? GroupName(f.New) : f.New,
                Relevant = f.Relevant && (f.LastDay == null || f.LastDay >= today)
                    && !(f is { Key: Holiday, Group: null, New: null } && IsPublicHoliday(stored, f.Old!, today))
            }).ToList();
            db.RuleChanges.AddRange(rows);
            result.Add(new Pending(byOrg.Key, actorId, rows, stored, tree));
        }
        return result;
    }

    /// <summary>A removed holiday the organization's region gives anyway: nothing changes for anybody.</summary>
    private static bool IsPublicHoliday(Organization org, string value, DateOnly today)
    {
        if (org.HolidayRegion is not { } region) return false;
        var parts = value.Split('|', 4);
        var date = DateOnly.ParseExact(parts[0], "yyyy-MM-dd", CultureInfo.InvariantCulture);
        var year = parts[2] == "" ? date.Year : today.Year;
        return HolidayPresets.For(region, year)?.Any(d => d.Date.Month == date.Month && d.Date.Day == date.Day) == true;
    }

    // ── After the save ──

    /// <summary>What applies to one person for a rule groups can override.</summary>
    private static string? Personal(string key, Organization org, GroupTree tree, int userId)
    {
        var groups = tree.EffectiveGroupsOf(userId).ToList();
        string Mode(RuleMode orgMode, Func<Group, RuleMode?> group) => EffectiveRuleResolver.Combine(orgMode, groups.Select(group)).ToString();
        switch (key)
        {
            case "editPastEntriesMode": return Mode(org.EditPastEntriesMode, g => g.EditPastEntriesMode);
            case "editPauseMode": return Mode(org.EditPauseMode, g => g.EditPauseMode);
            case "workScheduleChangeMode": return Mode(org.WorkScheduleChangeMode, g => g.WorkScheduleChangeMode);
            case "absenceSelfServiceMode": return Mode(org.AbsenceSelfServiceMode, g => g.AbsenceSelfServiceMode);
            case "coreHours": return EffectiveRuleResolver.CombineCoreHours(org, groups)?.ToString();
            case "coreHoursTolerance":
                // Without core hours the tolerance means nothing
                return EffectiveRuleResolver.CombineCoreHours(org, groups) == null ? null
                    : EffectiveRuleResolver.CombineCoreTolerance(org, groups).ToString(CultureInfo.InvariantCulture);
            case "visibilityInGroups": return MemberVisibility.EffectiveFor(org, groups).InGroups.ToString();
            case "visibilityOutsideGroups": return MemberVisibility.EffectiveFor(org, groups).OutsideGroups.ToString();
            default:
                return Bool(tree.ChainGroupsOf(userId).Any(id => tree.Effective(id).GroupAdminCanViewAllTimeEntries == true));
        }
    }

    /// <summary>Notifies everyone else for whom a relevant rule of the save is different now.</summary>
    internal static async Task NotifyAsync(TimeTrackingDbContext db, Pending pending, CancellationToken ct)
    {
        var rows = pending.Rows.Where(r => r.Relevant).ToList();
        if (rows.Count == 0) return;
        var org = await db.Organizations.AsNoTracking().FirstOrDefaultAsync(o => o.Id == pending.OrgId, ct);
        if (org == null) return;
        var tree = await GroupTree.LoadAsync(db, pending.OrgId, ct);
        var members = await db.UserOrganizations.AsNoTracking()
            .Where(uo => uo.OrganizationId == pending.OrgId && uo.UserId != pending.ActorId)
            .Select(uo => uo.UserId).ToListAsync(ct);

        bool Affects(RuleChange r, int user)
        {
            bool Differs(string key) => Personal(key, pending.OrgBefore, pending.TreeBefore, user) != Personal(key, org, tree, user);
            if (PersonalKeys.Contains(r.Key)) return Differs(r.Key);
            if (r.Key == ParentGroup) return PersonalKeys.Any(Differs);
            if (r.Key == PauseRule && !org.AutoPauseEnabled) return false;
            if (r.GroupId is { } group) return tree.ChainGroupsOf(user).Contains(group) || pending.TreeBefore.ChainGroupsOf(user).Contains(group);
            // A group with a region of its own does not follow the organization's
            return r.Key != HolidayRegion || tree.ChainGroupsOf(user).All(id => tree.Find(id)?.HolidayRegion == null);
        }
        var perUser = members.Select(u => (User: u, Rows: rows.Where(r => Affects(r, u)).ToList())).Where(p => p.Rows.Count > 0).ToList();
        if (perUser.Count == 0) return;

        var since = DateTime.UtcNow - MergeWindow;
        var open = (await db.Notifications
                .Where(n => n.OrganizationId == org.Id && n.Type == NotificationType && !n.IsRead && n.CreatedAt >= since && n.RuleChangeIds != null)
                .ToListAsync(ct))
            .GroupBy(n => n.UserId).ToDictionary(g => g.Key, g => g.MaxBy(n => n.Id)!);
        var earlierIds = open.Values.SelectMany(n => n.RuleChangeIds!).ToHashSet();
        var earlier = earlierIds.Count == 0 ? [] : await db.RuleChanges.AsNoTracking()
            .Where(r => r.OrganizationId == org.Id && earlierIds.Contains(r.Id)).ToDictionaryAsync(r => r.Id, ct);
        var actor = await db.Users.AsNoTracking().Where(u => u.Id == pending.ActorId).Select(u => u.FirstName + " " + u.LastName).FirstAsync(ct);

        foreach (var (user, changes) in perUser)
        {
            var before = open.GetValueOrDefault(user)?.RuleChangeIds!.Where(earlier.ContainsKey).Select(id => earlier[id]).ToList();
            if (before is { Count: > 0 } && before.All(r => r.ChangedByUserId == pending.ActorId))
            {
                var net = Net(before.Concat(changes)).SelectMany(n => n.Ids).Order().ToList();
                if (net.Count > 0) open[user].RuleChangeIds = net;
                else db.Notifications.Remove(open[user]);   // switched back before anybody read it
                continue;
            }
            db.Notifications.Add(new Notification
            {
                UserId = user,
                OrganizationId = org.Id,
                Title = "Organization rules updated",
                Message = $"{actor} changed the rules of \"{org.Name}\".",
                Type = NotificationType,
                RuleChangeIds = changes.Select(r => r.Id).ToList()
            });
        }
        await db.SaveChangesAsync(ct);
    }

    // ── Reading ──

    public sealed record NetChange(RuleChange Last, string? Old, List<int> Ids);

    /// <summary>Several changes of the same rule as one (first old value → last new value); what ended where it began is left out. Oldest first.</summary>
    public static List<NetChange> Net(IEnumerable<RuleChange> rows)
    {
        var result = new List<NetChange>();
        foreach (var r in rows.OrderBy(r => r.Id))
        {
            var i = r.OldValue == null && ListKeys.Contains(r.Key) ? -1
                : result.FindIndex(n => n.Last.Key == r.Key && n.Last.GroupId == r.GroupId && n.Last.NewValue == r.OldValue);
            if (i < 0) result.Add(new NetChange(r, r.OldValue, [r.Id]));
            // Back where it began: nothing to tell. Not for a group's rule: below it the organization's may have changed meanwhile
            else if (result[i].Old == r.NewValue && (r.GroupId == null || ListKeys.Contains(r.Key))) result.RemoveAt(i);
            else if (result[i].Old == r.NewValue) result[i] = new NetChange(r, r.OldValue, [r.Id]);
            else result[i] = new NetChange(r, result[i].Old, [.. result[i].Ids, r.Id]);
        }
        return result;
    }

    /// <summary>The net changes for display (newest first); the rows must include <see cref="RuleChange.ChangedByUser"/>.</summary>
    internal static List<RuleChangeResponse> NetResponses(IEnumerable<RuleChange> rows) =>
        Net(rows).Select(n => ToResponse(n.Last) with { OldValue = n.Old }).Reverse().ToList();

    internal static RuleChangeResponse ToResponse(RuleChange r) => new()
    {
        Id = r.Id,
        At = r.At,
        ChangedBy = r.ChangedByUser is { } u ? $"{u.FirstName} {u.LastName}".Trim() : null,
        GroupId = r.GroupId,
        GroupName = r.GroupName,
        Key = r.Key,
        OldValue = r.OldValue,
        NewValue = r.NewValue
    };
}
