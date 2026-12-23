namespace TimeTracking.Api.Services;

/// <summary>Section <c>Operations</c> (env <c>Operations__OperatorEmails</c>, <c>Operations__Enabled</c>).</summary>
public class OperationsSettings
{
    /// <summary>Record response times and usage counts. Off = nothing is measured or stored.</summary>
    public bool Enabled { get; set; } = true;

    /// <summary>Who may see the server-wide response times: e-mail addresses, separated by commas, semicolons or spaces.</summary>
    public string OperatorEmails { get; set; } = "";

    public bool IsOperator(string? email) =>
        !string.IsNullOrWhiteSpace(email)
        && OperatorEmails.Split([',', ';', ' '], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Contains(email.Trim(), StringComparer.OrdinalIgnoreCase);
}
