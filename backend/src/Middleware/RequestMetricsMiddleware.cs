using System.Diagnostics;
using System.Security.Claims;
using System.Text.RegularExpressions;
using TimeTracking.Api.Data;
using TimeTracking.Api.Services;

namespace TimeTracking.Api.Middleware;

/// <summary>
/// Measures every API request: how long, how it ended, how many SQL commands, by route template. A successful request
/// to <c>organizations/{slug}/…</c> also marks the caller as active in that organization for the day.
/// Sits outside the exception handler, so it sees the final status code; recording never fails a request.
/// </summary>
public sealed partial class RequestMetricsMiddleware(RequestDelegate next, OperationsRecorder recorder, ILogger<RequestMetricsMiddleware> logger)
{
    /// <summary>Calls that hit no endpoint are one line, whatever path and method the client made up.</summary>
    public const string UnknownRoute = "(unknown)";

    private static readonly string[] TerminalPollRoutes = ["terminal/state", "terminal/info"];

    public async Task InvokeAsync(HttpContext context)
    {
        if (!context.Request.Path.StartsWithSegments("/api") || HttpMethods.IsOptions(context.Request.Method))
        {
            await next(context);
            return;
        }

        var sql = SqlCommandCounter.Begin();
        var start = Stopwatch.GetTimestamp();
        var status = StatusCodes.Status500InternalServerError;
        try
        {
            await next(context);
            status = context.Response.StatusCode;
        }
        finally
        {
            try
            {
                Record(context, status, Stopwatch.GetElapsedTime(start).TotalMilliseconds, sql.Count);
            }
            catch (Exception ex)
            {
                logger.LogWarning(ex, "Could not record a request metric.");
            }
        }
    }

    private void Record(HttpContext context, int status, double ms, int sqlCommands)
    {
        // The client left: whatever the handler made of it is no server error
        if (context.RequestAborted.IsCancellationRequested) status = StatusCodes.Status499ClientClosedRequest;
        var now = DateTime.UtcNow;
        var template = (context.GetEndpoint() as RouteEndpoint)?.RoutePattern.RawText;
        if (template == null)
        {
            recorder.Request("*", UnknownRoute, status, ms, sqlCommands, now);
            return;
        }
        var route = Normalize(template);
        // Every terminal asks every few seconds: thousands of quick answers a day would hide everybody else's times
        if (TerminalPollRoutes.Contains(route) && status < 400) return;
        recorder.Request(context.Request.Method.ToUpperInvariant(), route, status, ms, sqlCommands, now);

        if (status < 400 && context.GetRouteValue("slug") is string slug
            && int.TryParse(context.User.FindFirst(ClaimTypes.NameIdentifier)?.Value, out var userId))
            recorder.ActiveMember(slug, userId, now);
    }

    /// <summary>"api/v{version:apiVersion}/organizations/{slug}/members/{id:int}" → "organizations/{slug}/members/{id}".</summary>
    public static string Normalize(string template) =>
        Constraint().Replace(template.TrimStart('/'), "{$1}").Replace("api/v{version}/", "");

    [GeneratedRegex(@"\{\**([^}:=?]+)[^}]*\}")]
    private static partial Regex Constraint();
}
