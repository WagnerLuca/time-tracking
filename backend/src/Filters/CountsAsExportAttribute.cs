using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using TimeTracking.Api.Models.Dtos;
using TimeTracking.Api.Services;

namespace TimeTracking.Api.Filters;

/// <summary>
/// The file this action returns counts as one export of its organization (usage figures, a number per day and nothing
/// about who or what). Without an organization, like a personal CSV over all of them, nothing is counted.
/// </summary>
[AttributeUsage(AttributeTargets.Method)]
public sealed class CountsAsExportAttribute : ActionFilterAttribute
{
    private static readonly object SlugKey = new();

    public override void OnActionExecuting(ActionExecutingContext context) =>
        context.HttpContext.Items[SlugKey] = context.RouteData.Values["slug"] as string
            ?? context.ActionArguments.Values.OfType<PayrollExportRequest>().FirstOrDefault()?.OrgSlug
            ?? context.ActionArguments.Values.OfType<ExportRequest>().FirstOrDefault()?.OrganizationSlug;

    public override void OnActionExecuted(ActionExecutedContext context)
    {
        if (context.Result is FileResult && context.HttpContext.Items[SlugKey] is string { Length: > 0 } slug)
            context.HttpContext.RequestServices.GetService<OperationsRecorder>()?.Export(slug, DateTime.UtcNow);
    }
}
