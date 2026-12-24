using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace TimeTracking.Api.Migrations
{
    /// <inheritdoc />
    public partial class TerminalCardSetup : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "SetupNumber",
                table: "TerminalPunches",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "CardSetupEndsAt",
                table: "ApiKeys",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "CardSetupStartedAt",
                table: "ApiKeys",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "LastSeenAt",
                table: "ApiKeys",
                type: "timestamp with time zone",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "SetupNumber",
                table: "TerminalPunches");

            migrationBuilder.DropColumn(
                name: "CardSetupEndsAt",
                table: "ApiKeys");

            migrationBuilder.DropColumn(
                name: "CardSetupStartedAt",
                table: "ApiKeys");

            migrationBuilder.DropColumn(
                name: "LastSeenAt",
                table: "ApiKeys");
        }
    }
}
