import {
  SURFACE_KINDS,
  type CoverageRatio,
  type SurfaceManifest,
  type CoverageReport,
} from "./types.js";
function formatRatioCell(ratio: CoverageRatio): string {
  const effective = ratio.total - ratio.ignored;
  if (effective === 0) {
    return ratio.ignored > 0 ? `0/0 (${ratio.ignored} ign)` : "-";
  }
  const suffix = ratio.ignored > 0 ? ` (${ratio.ignored} ign)` : "";
  return `${ratio.covered}/${effective} (${ratio.percentage}%)${suffix}`;
}

function padRight(value: string, width: number): string {
  return value.length >= width ? value : `${value}${" ".repeat(width - value.length)}`;
}

/** Formats the Surface Manifest as a clean human-readable table. */
export function formatInventoryTable(manifest: SurfaceManifest): string {
  const lines: string[] = [];
  lines.push(
    `Surface Inventory: ${manifest.units.length} unit(s), ${manifest.operations.length} operation(s), ${manifest.specs.length} spec(s), ${manifest.scenarios.length} scenario(s)`,
  );
  lines.push("");

  if (manifest.operations.length === 0) {
    lines.push("No public operations discovered.");
    return lines.join("\n");
  }

  const headers = ["Unit", "Kind", "Operation", "Canonical Test File"];
  const rows = manifest.operations.map((op) => [
    `${op.unitKind}:${op.unitName}`,
    op.kind,
    op.internal ? `${op.id} (internal)` : op.id,
    op.canonicalTestFile,
  ]);

  const widths = headers.map((header, index) =>
    Math.max(header.length, ...rows.map((row) => row[index]!.length)),
  );

  lines.push(headers.map((header, i) => padRight(header, widths[i]!)).join("  "));
  lines.push(widths.map((w) => "-".repeat(w)).join("  "));
  for (const row of rows) {
    lines.push(row.map((cell, i) => padRight(cell, widths[i]!)).join("  "));
  }
  return lines.join("\n");
}

export interface FormatCoverageOptions {
  readonly showUncovered?: boolean;
}

/** Formats the coverage report as a terminal table. */
export function formatCoverageTable(
  report: CoverageReport,
  options: FormatCoverageOptions = {},
): string {
  const lines: string[] = [];
  lines.push("Zaytra Test & Specification Coverage");
  lines.push("====================================");
  lines.push(
    `Linked scenarios:    ${formatRatioCell(report.totals.linkedScenarios)}  [E2E: ${formatRatioCell(report.totals.scenariosE2e)}, Unit: ${formatRatioCell(report.totals.scenariosUnit)}]`,
  );
  if (report.totals.ui.total || report.ui.issues.length) {
    lines.push(
      "UI scenarios:        " +
        formatRatioCell(report.totals.linkedUi) +
        " linked, " +
        formatRatioCell(report.totals.ui) +
        " passed (see --ui)",
    );
  }
  lines.push("Linked operations:   " + formatRatioCell(report.totals.linkedOperations));
  lines.push("Executed operations: " + formatRatioCell(report.totals.executedOperations));
  lines.push("Passed scenarios:    " + formatRatioCell(report.totals.passedScenarios));
  lines.push("Passed operations:   " + formatRatioCell(report.totals.passedOperations));
  lines.push("Covered scenarios:   " + formatRatioCell(report.totals.scenarios));
  lines.push(`Public Operations:   ${formatRatioCell(report.totals.operations)}`);
  lines.push(`Operations in Specs: ${formatRatioCell(report.totals.specifiedOperations)}`);
  if (report.hasRuntimeReport) {
    lines.push(
      "Runtime Report: " +
        report.runtime?.topology +
        " (" +
        (report.runtime?.complete ? "full" : "partial") +
        ")",
    );
  }
  lines.push("");

  if (!report.hasRuntimeReport) {
    lines.push("No runtime report. Execution and passing coverage are unconfirmed.");
  }
  if (report.missingTests.length) {
    lines.push("Missing test executions: " + report.missingTests.length);
  }
  if (report.metadataIssues.length) {
    lines.push("E2E metadata diagnostics: " + report.metadataIssues.length + " (see --json)");
  }
  lines.push(...report.runtimeAlignmentWarnings);
  const kindHeaders = ["Surface Kind", "Tested", "Total"];
  const kindRows = SURFACE_KINDS.filter((kind) => report.totals.byKind[kind].total > 0).map(
    (kind) => [
      kind,
      formatRatioCell(report.totals.byKind[kind]),
      String(report.totals.byKind[kind].total),
    ],
  );
  if (kindRows.length > 0) {
    const widths = kindHeaders.map((h, i) =>
      Math.max(h.length, ...kindRows.map((r) => r[i]!.length)),
    );
    lines.push(kindHeaders.map((h, i) => padRight(h, widths[i]!)).join("  "));
    lines.push(widths.map((w) => "-".repeat(w)).join("  "));
    for (const row of kindRows) {
      lines.push(row.map((cell, i) => padRight(cell, widths[i]!)).join("  "));
    }
    lines.push("");
  }

  const unitHeaders = ["Unit", "Scenarios", "Operations Tested", "Operations Specified"];
  const unitRows = report.units.map((unit) => [
    unit.unitKind === "shared" ? "shared" : `${unit.unitKind}:${unit.unitName}`,
    formatRatioCell(unit.scenarios),
    formatRatioCell(unit.operations),
    formatRatioCell(unit.specifiedOperations),
  ]);
  if (unitRows.length > 0) {
    const widths = unitHeaders.map((h, i) =>
      Math.max(h.length, ...unitRows.map((r) => r[i]!.length)),
    );
    lines.push(unitHeaders.map((h, i) => padRight(h, widths[i]!)).join("  "));
    lines.push(widths.map((w) => "-".repeat(w)).join("  "));
    for (const row of unitRows) {
      lines.push(row.map((cell, i) => padRight(cell, widths[i]!)).join("  "));
    }
  }

  if (report.danglingScenarios.length > 0) {
    lines.push("");
    lines.push(`Dangling scenario IDs (${report.danglingScenarios.length}):`);
    for (const item of report.danglingScenarios.slice(0, 20)) {
      lines.push(`  - ${item.scenarioId}: ${item.files.join(", ")}`);
    }
  }

  if (report.layoutIssues.length > 0) {
    lines.push("");
    lines.push(`E2E layout diagnostics (${report.layoutIssues.length}):`);
    for (const issue of report.layoutIssues.slice(0, 20)) {
      lines.push(`  - [${issue.severity}] ${issue.file}: ${issue.reason}`);
    }
    if (report.layoutIssues.length > 20) {
      lines.push(`  ... and ${report.layoutIssues.length - 20} more`);
    }
  }

  if (report.specStatusInsights.length > 0) {
    lines.push("");
    lines.push(`Spec status insights (${report.specStatusInsights.length}):`);
    for (const insight of report.specStatusInsights) {
      lines.push(`  - [${insight.suggestedAction}] ${insight.specPath}: ${insight.details}`);
    }
  }

  if (options.showUncovered) {
    const uncoveredOps = report.operations.filter((item) => !item.covered && !item.ignoredReason);
    if (uncoveredOps.length > 0) {
      lines.push("");
      lines.push(`Uncovered operations (${uncoveredOps.length}):`);
      for (const item of uncoveredOps) {
        const specTag = item.specified ? `specs: ${item.specIds.join(",")}` : "NO SPEC";
        lines.push(
          `  - [${item.operation.kind}] ${item.operation.id} (${specTag}) -> ${item.operation.canonicalTestFile}`,
        );
      }
    }

    const uncoveredScenarios = report.scenarios.filter(
      (item) => !item.covered && !item.ignoredReason,
    );
    if (uncoveredScenarios.length > 0) {
      lines.push("");
      lines.push(`Uncovered scenarios (${uncoveredScenarios.length}):`);
      for (const item of uncoveredScenarios) {
        lines.push(
          `  - ${item.scenario.id} (${item.scenario.specPath}): ${item.scenario.title || item.scenario.requirementId}`,
        );
      }
    }
  }

  return lines.join("\n");
}

/** Formats the coverage report as GitHub-flavored Markdown. */
export function formatCoverageMarkdown(
  report: CoverageReport,
  options: FormatCoverageOptions = {},
): string {
  const lines: string[] = [];
  lines.push("# Zaytra Test & Specification Coverage");
  lines.push("");
  lines.push(
    "Runtime evidence: " +
      (report.runtime
        ? report.runtime.topology + (report.runtime.complete ? " (full)" : " (partial)")
        : "none"),
    "",
  );
  if (report.missingTests.length) {
    lines.push("Missing test executions: " + report.missingTests.length, "");
  }
  if (report.metadataIssues.length) {
    lines.push("E2E metadata diagnostics: " + report.metadataIssues.length, "");
  }
  lines.push("| Metric | Coverage |");
  lines.push("| --- | --- |");
  for (const key of [
    "linkedUi",
    "ui",
    "linkedScenarios",
    "linkedOperations",
    "executedOperations",
    "passedScenarios",
    "passedOperations",
  ] as const) {
    lines.push("| " + key + " | " + formatRatioCell(report.totals[key]) + " |");
  }
  lines.push(`| Canonical scenarios (\`SC-*\`) | ${formatRatioCell(report.totals.scenarios)} |`);
  lines.push(`| Linked scenarios (E2E) | ${formatRatioCell(report.totals.scenariosE2e)} |`);
  lines.push(
    `| Linked scenarios (Unit / Integration) | ${formatRatioCell(report.totals.scenariosUnit)} |`,
  );
  lines.push(`| Public operations tested | ${formatRatioCell(report.totals.operations)} |`);
  lines.push(
    `| Public operations specified | ${formatRatioCell(report.totals.specifiedOperations)} |`,
  );
  lines.push("");

  lines.push("## Coverage by Surface Kind");
  lines.push("");
  lines.push("| Surface Kind | Tested |");
  lines.push("| --- | --- |");
  for (const kind of SURFACE_KINDS) {
    const ratio = report.totals.byKind[kind];
    if (ratio.total > 0) {
      lines.push(`| \`${kind}\` | ${formatRatioCell(ratio)} |`);
    }
  }
  lines.push("");

  lines.push("## Coverage by Unit");
  lines.push("");
  lines.push("| Unit | Scenarios | Operations Tested | Operations Specified |");
  lines.push("| --- | --- | --- | --- |");
  for (const unit of report.units) {
    const label = unit.unitKind === "shared" ? "shared" : `${unit.unitKind}:${unit.unitName}`;
    lines.push(
      `| \`${label}\` | ${formatRatioCell(unit.scenarios)} | ${formatRatioCell(unit.operations)} | ${formatRatioCell(unit.specifiedOperations)} |`,
    );
  }

  if (options.showUncovered) {
    const uncoveredOps = report.operations.filter((item) => !item.covered && !item.ignoredReason);
    if (uncoveredOps.length > 0) {
      lines.push("");
      lines.push(`## Uncovered Operations (${uncoveredOps.length})`);
      lines.push("");
      lines.push("| Operation | Kind | Spec | Canonical Test File |");
      lines.push("| --- | --- | --- | --- |");
      for (const item of uncoveredOps) {
        const specs = item.specified ? item.specIds.join(", ") : "missing";
        lines.push(
          `| \`${item.operation.id}\` | \`${item.operation.kind}\` | ${specs} | \`${item.operation.canonicalTestFile}\` |`,
        );
      }
    }

    const uncoveredScenarios = report.scenarios.filter(
      (item) => !item.covered && !item.ignoredReason,
    );
    if (uncoveredScenarios.length > 0) {
      lines.push("");
      lines.push(`## Uncovered Scenarios (${uncoveredScenarios.length})`);
      lines.push("");
      lines.push("| Scenario | Spec | Title |");
      lines.push("| --- | --- | --- |");
      for (const item of uncoveredScenarios) {
        lines.push(
          `| \`${item.scenario.id}\` | \`${item.scenario.specPath}\` | ${item.scenario.title || "-"} |`,
        );
      }
    }
  }

  return `${lines.join("\n")}\n`;
}

export function formatUiCoverage(
  report: CoverageReport,
  options: { markdown?: boolean; uncovered?: boolean },
) {
  const lines = [
    (options.markdown ? "# " : "") + "UI E2E coverage",
    "",
    "Linked: " + formatRatioCell(report.totals.linkedUi),
    report.runtime
      ? "Passed (" + report.runtime.topology + "): " + formatRatioCell(report.totals.ui)
      : "No runtime report. Passing coverage is unconfirmed.",
    "",
  ];
  for (const item of report.ui.items) {
    if (options.uncovered && item.covered) {
      continue;
    }
    let status = report.runtime ? "unconfirmed" : "linked";
    if (item.covered) {
      status = "passed";
    } else if (!item.tests.length) {
      status = "missing";
    }
    lines.push(
      "- " +
        item.file +
        ":" +
        item.line +
        (item.scope ? " (" + item.scope + ")" : "") +
        " [" +
        status +
        "] " +
        item.id +
        " " +
        item.title,
    );
    for (const test of item.tests) {
      lines.push("  - " + test.file + " — " + test.title);
    }
  }
  for (const entry of report.ui.ignored) {
    lines.push("- Ignored " + entry.file + ": " + entry.reason);
  }
  for (const issue of report.ui.issues) {
    lines.push("- Error: " + issue);
  }
  return lines.join("\n") + "\n";
}
