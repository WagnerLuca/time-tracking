using TimeTracking.Api.Models.Dtos;
using Asp.Versioning;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using TimeTracking.Api.Filters;
using TimeTracking.Api.Services;

namespace TimeTracking.Api.Controllers;

/// <summary>
/// Generates printable PDF working-hours reports for organization members.
/// </summary>
[ApiController]
[ApiVersion("1.0")]
[Route("api/v{version:apiVersion}/organizations")]
[Authorize]
[EnableRateLimiting("General")]
public class ReportsController : OrganizationBaseController
{
    private readonly IPdfReportService _reportService;

    public ReportsController(IPdfReportService reportService)
    {
        _reportService = reportService;
    }

    /// <summary>
    /// Downloads a day-by-day PDF report for one calendar month.
    /// Allowed for the member themselves, org Admins/Owners, or a Group Admin with export capability.
    /// </summary>
    /// <param name="slug">Organization URL slug.</param>
    /// <param name="memberId">Target member user ID.</param>
    /// <param name="year">Report year.</param>
    /// <param name="month">Report month (1-12).</param>
    [HttpGet("{slug}/members/{memberId}/balance")]
    [RequireOrgRole]
    [ProducesResponseType(typeof(BalanceResponse), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetBalance(string slug, int memberId)
    {
        if (GetCurrentUserId() is not int callerId) return Unauthorized();
        return ToResponse(await _reportService.GetBalanceAsync(slug, callerId, memberId));
    }

    /// <summary>
    /// A member's balance at the end of every day of a range, for the trend chart. Same permissions as the balance.
    /// </summary>
    /// <param name="slug">Organization URL slug.</param>
    /// <param name="memberId">Target member user ID.</param>
    /// <param name="from">First local day (default: 12 weeks before <paramref name="to"/>).</param>
    /// <param name="to">Last local day (default and at the latest: yesterday).</param>
    [HttpGet("{slug}/members/{memberId}/balance/history")]
    [RequireOrgRole]
    [ProducesResponseType(typeof(List<BalancePoint>), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetBalanceHistory(string slug, int memberId, [FromQuery] DateOnly? from, [FromQuery] DateOnly? to)
    {
        if (GetCurrentUserId() is not int callerId) return Unauthorized();
        return ToResponse(await _reportService.GetBalanceHistoryAsync(slug, callerId, memberId, from, to));
    }

    /// <summary>
    /// Downloads a day-by-day PDF report for one calendar month.
    /// </summary>
    [HttpGet("{slug}/members/{memberId}/reports/monthly")]
    [CountsAsExport]
    [RequireOrgRole]
    [ProducesResponseType(typeof(FileContentResult), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetMonthlyReport(string slug, int memberId, [FromQuery] int year, [FromQuery] int month, [FromQuery] string? lang = null)
    {
        var callerId = GetCurrentUserId();
        if (callerId == null) return Unauthorized();

        var result = await _reportService.GenerateMonthlyReportAsync(slug, callerId.Value, memberId, year, month, lang);
        if (!result.IsSuccess) return ToResponse(result);

        var fileName = $"time-report-{slug}-member{memberId}-{year:0000}-{month:00}.pdf";
        return File(result.Data!, "application/pdf", fileName);
    }

    /// <summary>
    /// Downloads a month-by-month PDF summary report for one calendar year.
    /// Allowed for the member themselves, org Admins/Owners, or a Group Admin with export capability.
    /// </summary>
    /// <param name="slug">Organization URL slug.</param>
    /// <param name="memberId">Target member user ID.</param>
    /// <param name="year">Report year.</param>
    [HttpGet("{slug}/members/{memberId}/reports/yearly")]
    [CountsAsExport]
    [RequireOrgRole]
    [ProducesResponseType(typeof(FileContentResult), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetYearlyReport(string slug, int memberId, [FromQuery] int year, [FromQuery] string? lang = null)
    {
        var callerId = GetCurrentUserId();
        if (callerId == null) return Unauthorized();

        var result = await _reportService.GenerateYearlyReportAsync(slug, callerId.Value, memberId, year, lang);
        if (!result.IsSuccess) return ToResponse(result);

        var fileName = $"time-report-{slug}-member{memberId}-{year:0000}.pdf";
        return File(result.Data!, "application/pdf", fileName);
    }
}
