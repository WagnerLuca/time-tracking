using Asp.Versioning;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using TimeTracking.Api.Filters;
using TimeTracking.Api.Models.Dtos;
using TimeTracking.Api.Services;

namespace TimeTracking.Api.Controllers;

/// <summary>The change history of an organization's rules (every member, read-only).</summary>
[ApiController]
[ApiVersion("1.0")]
[Route("api/v{version:apiVersion}/organizations/{slug}/rule-changes")]
[Authorize]
[EnableRateLimiting("General")]
public class RuleChangesController(RuleChangeService service) : OrganizationBaseController
{
    /// <summary>Who changed which rule from what to what, newest first.</summary>
    /// <param name="slug">Organization.</param>
    /// <param name="recent">Only changes of the last four weeks that matter to members.</param>
    /// <param name="before">Continue after this change id.</param>
    /// <param name="limit">1 to 100.</param>
    [HttpGet]
    [RequireOrgRole]
    [ProducesResponseType(typeof(RuleChangesResponse), StatusCodes.Status200OK)]
    public async Task<IActionResult> Get(string slug, [FromQuery] bool recent = false, [FromQuery] int? before = null, [FromQuery] int limit = 30) =>
        GetCurrentUserId() is int userId ? ToResponse(await service.GetAsync(slug, userId, recent, before, limit)) : Unauthorized();
}
