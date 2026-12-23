using System.Security.Claims;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using TimeTracking.Api.Services;

namespace TimeTracking.Api.Filters;

/// <summary>Only the people listed in <c>Operations:OperatorEmails</c>, with a confirmed address (<see cref="OperationsService.IsOperatorAsync"/>).</summary>
[AttributeUsage(AttributeTargets.Method | AttributeTargets.Class)]
public sealed class RequireOperatorAttribute() : TypeFilterAttribute(typeof(OperatorFilter))
{
    private sealed class OperatorFilter(OperationsService operations) : IAsyncActionFilter
    {
        public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
        {
            if (int.TryParse(context.HttpContext.User.FindFirst(ClaimTypes.NameIdentifier)?.Value, out var userId)
                && await operations.IsOperatorAsync(userId))
            {
                await next();
                return;
            }
            context.Result = new ObjectResult(new ProblemDetails
            {
                Type = "https://httpstatuses.io/403", Title = "Forbidden", Status = StatusCodes.Status403Forbidden,
                Detail = "Only the operators of this server may see this.",
                Extensions = { ["code"] = "operations.operatorOnly" }
            })
            { StatusCode = StatusCodes.Status403Forbidden };
        }
    }
}
