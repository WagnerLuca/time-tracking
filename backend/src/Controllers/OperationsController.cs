using Asp.Versioning;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using TimeTracking.Api.Filters;
using TimeTracking.Api.Models;
using TimeTracking.Api.Models.Dtos;
using TimeTracking.Api.Services;

namespace TimeTracking.Api.Controllers;

/// <summary>Response times of the server (operators) and usage of an organization (its owner).</summary>
[ApiController]
[ApiVersion("1.0")]
[Route("api/v{version:apiVersion}")]
[Authorize]
[EnableRateLimiting("General")]
public class OperationsController(OperationsService service) : OrganizationBaseController
{
    /// <summary>Whether the caller is an operator (configured in <c>Operations:OperatorEmails</c>).</summary>
    [HttpGet("operations/access")]
    [ProducesResponseType(typeof(OperationsAccessResponse), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetAccess() =>
        GetCurrentUserId() is int userId ? Ok(new OperationsAccessResponse { Operator = await service.IsOperatorAsync(userId) }) : Unauthorized();

    /// <summary>
    /// Requests, errors, p50/p95 and SQL commands: the last 24 hours by hour (<c>days</c> = 1) or the last 7, 30 or 90
    /// days by day, and per endpoint. <c>method</c> and <c>route</c> narrow the trend to one endpoint.
    /// </summary>
    [HttpGet("operations/response-times")]
    [RequireOperator]
    [ProducesResponseType(typeof(ResponseTimesResponse), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetResponseTimes([FromQuery] int days = 1, [FromQuery] string? method = null, [FromQuery] string? route = null) =>
        ToResponse(await service.GetResponseTimesAsync(days, method, route));

    /// <summary>Usage of the organization over the last 7, 30 or 90 completed days, counts only (owner).</summary>
    [HttpGet("organizations/{slug}/usage")]
    [RequireOrgRole(OrganizationRole.Owner)]
    [ProducesResponseType(typeof(OrganizationUsageResponse), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetUsage(string slug, [FromQuery] int days = 30) =>
        ToResponse(await service.GetUsageAsync(slug, days));
}
