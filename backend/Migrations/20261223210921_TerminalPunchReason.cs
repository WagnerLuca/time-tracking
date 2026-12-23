using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace TimeTracking.Api.Migrations
{
    /// <inheritdoc />
    public partial class TerminalPunchReason : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_TerminalPunches_OrganizationId_ScannedAt",
                table: "TerminalPunches");

            migrationBuilder.AddColumn<string>(
                name: "Code",
                table: "TerminalPunches",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_TerminalPunches_OrganizationId_ReceivedAt",
                table: "TerminalPunches",
                columns: new[] { "OrganizationId", "ReceivedAt" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_TerminalPunches_OrganizationId_ReceivedAt",
                table: "TerminalPunches");

            migrationBuilder.DropColumn(
                name: "Code",
                table: "TerminalPunches");

            migrationBuilder.CreateIndex(
                name: "IX_TerminalPunches_OrganizationId_ScannedAt",
                table: "TerminalPunches",
                columns: new[] { "OrganizationId", "ScannedAt" });
        }
    }
}
