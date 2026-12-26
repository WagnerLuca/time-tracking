using Microsoft.EntityFrameworkCore;
using TimeTracking.Api.Data;
using TimeTracking.Api.Models;
using TimeTracking.Api.Models.Dtos;

namespace TimeTracking.Api.Services;

/// <summary>Reads the history <see cref="RuleHistory"/> writes. Read-only on purpose: nobody can edit or delete it.</summary>
public class RuleChangeService(TimeTrackingDbContext context)
{
    /// <summary>How long a change counts as recent.</summary>
    public const int RecentDays = 28;

    /// <summary>
    /// Org admins see everything; everyone else the organization's rules (without the technical ones) and those of the groups
    /// they belong to or lead. <paramref name="recent"/>: only relevant changes of the last weeks, repeated ones as one.
    /// </summary>
    public async Task<ServiceResult<RuleChangesResponse>> GetAsync(string slug, int callerUserId, bool recent, int? before, int limit)
    {
        var org = await context.FindOrgBySlugAsync(slug);
        if (org == null) return ServiceResult.NotFound<RuleChangesResponse>("Organization not found");
        var role = await context.GetOrgRoleAsync(callerUserId, org.Id);
        if (role == null) return ServiceResult.Forbidden<RuleChangesResponse>();

        var query = context.RuleChanges.AsNoTracking().Include(r => r.ChangedByUser).Where(r => r.OrganizationId == org.Id);
        if (role < OrganizationRole.Admin)
        {
            var tree = await GroupTree.LoadAsync(context, org.Id);
            var groups = tree.ChainGroupsOf(callerUserId);
            groups.UnionWith(tree.AdministeredBy(callerUserId).SelectMany(tree.Subtree));
            var adminOnly = RuleHistory.AdminOnlyKeys;
            query = query.Where(r => !adminOnly.Contains(r.Key) && (r.GroupId == null || groups.Contains(r.GroupId.Value)));
        }
        limit = Math.Clamp(limit, 1, 100);
        if (recent)
        {
            var since = DateTime.UtcNow.AddDays(-RecentDays);
            var rows = await query.Where(r => r.Relevant && r.At >= since).OrderByDescending(r => r.Id).Take(200).ToListAsync();
            var net = RuleHistory.NetResponses(rows);
            return ServiceResult.Ok(new RuleChangesResponse { Items = net.Take(limit).ToList(), HasMore = net.Count > limit });
        }
        if (before is { } id) query = query.Where(r => r.Id < id);
        var page = await query.OrderByDescending(r => r.Id).Take(limit + 1).ToListAsync();
        return ServiceResult.Ok(new RuleChangesResponse
        {
            Items = page.Take(limit).Select(RuleHistory.ToResponse).ToList(),
            HasMore = page.Count > limit
        });
    }
}
