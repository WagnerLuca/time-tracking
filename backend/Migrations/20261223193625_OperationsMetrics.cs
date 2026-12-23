using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace TimeTracking.Api.Migrations
{
    /// <inheritdoc />
    public partial class OperationsMetrics : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "RequestMetrics",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    Hour = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    Method = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
                    Route = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: false),
                    Requests = table.Column<int>(type: "integer", nullable: false),
                    ClientErrors = table.Column<int>(type: "integer", nullable: false),
                    ServerErrors = table.Column<int>(type: "integer", nullable: false),
                    TotalMs = table.Column<double>(type: "double precision", nullable: false),
                    MaxMs = table.Column<double>(type: "double precision", nullable: false),
                    SqlCommands = table.Column<long>(type: "bigint", nullable: false),
                    B0 = table.Column<int>(type: "integer", nullable: false),
                    B1 = table.Column<int>(type: "integer", nullable: false),
                    B2 = table.Column<int>(type: "integer", nullable: false),
                    B3 = table.Column<int>(type: "integer", nullable: false),
                    B4 = table.Column<int>(type: "integer", nullable: false),
                    B5 = table.Column<int>(type: "integer", nullable: false),
                    B6 = table.Column<int>(type: "integer", nullable: false),
                    B7 = table.Column<int>(type: "integer", nullable: false),
                    B8 = table.Column<int>(type: "integer", nullable: false),
                    B9 = table.Column<int>(type: "integer", nullable: false),
                    B10 = table.Column<int>(type: "integer", nullable: false),
                    B11 = table.Column<int>(type: "integer", nullable: false),
                    B12 = table.Column<int>(type: "integer", nullable: false),
                    B13 = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_RequestMetrics", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "UsageDays",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    OrganizationId = table.Column<int>(type: "integer", nullable: false),
                    Day = table.Column<DateOnly>(type: "date", nullable: false),
                    Exports = table.Column<int>(type: "integer", nullable: false),
                    Members = table.Column<int>(type: "integer", nullable: true),
                    ActiveMembers = table.Column<int>(type: "integer", nullable: true),
                    PushMembers = table.Column<int>(type: "integer", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_UsageDays", x => x.Id);
                    table.ForeignKey(
                        name: "FK_UsageDays_Organizations_OrganizationId",
                        column: x => x.OrganizationId,
                        principalTable: "Organizations",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "UsageMarks",
                columns: table => new
                {
                    OrganizationId = table.Column<int>(type: "integer", nullable: false),
                    Day = table.Column<DateOnly>(type: "date", nullable: false),
                    UserId = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_UsageMarks", x => new { x.OrganizationId, x.Day, x.UserId });
                    table.ForeignKey(
                        name: "FK_UsageMarks_Organizations_OrganizationId",
                        column: x => x.OrganizationId,
                        principalTable: "Organizations",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_UsageMarks_Users_UserId",
                        column: x => x.UserId,
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_RequestMetrics_Hour_Route_Method",
                table: "RequestMetrics",
                columns: new[] { "Hour", "Route", "Method" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_UsageDays_OrganizationId_Day",
                table: "UsageDays",
                columns: new[] { "OrganizationId", "Day" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_UsageMarks_UserId",
                table: "UsageMarks",
                column: "UserId");

            // "Who used the app today" is for the counting job only: no request, not even an owner's, can read it
            migrationBuilder.Sql(@"
                ALTER TABLE ""UsageMarks"" ENABLE ROW LEVEL SECURITY;
                ALTER TABLE ""UsageMarks"" FORCE ROW LEVEL SECURITY;
                CREATE POLICY system_only ON ""UsageMarks""
                    USING (current_setting('app.bypass_rls', true) = 'on')
                    WITH CHECK (current_setting('app.bypass_rls', true) = 'on');");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "RequestMetrics");

            migrationBuilder.DropTable(
                name: "UsageDays");

            migrationBuilder.DropTable(
                name: "UsageMarks");
        }
    }
}
