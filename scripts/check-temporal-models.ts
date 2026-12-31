import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { globSync } from "glob";
import { getTableColumns, getViewSelectedFields, is, Table, View } from "drizzle-orm";
import { PgArray, type PgColumn } from "drizzle-orm/pg-core";

const sample = "2026-01-02 03:04:05.123456+00";
const seen = new Set<object>();
const failures: string[] = [];
let count = 0;

// Inspect the actual exports, including helpers shared by many model properties.
function checkColumn(name: string, column: PgColumn) {
  let base = column;
  let depth = 0;
  while (is(base, PgArray)) {
    base = base.baseColumn;
    depth++;
  }
  if (!["PgDate", "PgDateString", "PgTimestamp", "PgTimestampString"].includes(base.columnType)) {
    return;
  }
  count++;
  const date = base.columnType.startsWith("PgDate");
  const zoned = "withTimezone" in base && base.withTimezone;
  const raw = date ? sample.slice(0, 10) : zoned ? sample : sample.slice(0, -3);
  const exact = date ? raw : "2026-01-02T03:04:05.123456" + (zoned ? "Z" : "");
  try {
    assert.equal(base.dataType, "string");
    assert.equal(base.mapFromDriverValue(raw), exact);
    assert.throws(() => base.mapToDriverValue(date ? "2026-02-29" : exact.replace("456", "4567")));
    if (depth) {
      let input = `{"${raw}",NULL}`;
      let expected: unknown = [exact, null];
      for (let n = 1; n < depth; n++) {
        input = `{${input}}`;
        expected = [expected];
      }
      assert.deepEqual(column.mapFromDriverValue(input), expected);
    }
  } catch (error) {
    failures.push(name + " " + String(error));
  }
}

// SQL casts happen before the result decoder could detect rounding. Catch the
// raw patterns used by business repositories, including prepared placeholders.
// A generic SQL parameter does not declare its type, so this is deliberately
// a source guard, not a SQL parser or a promise to check arbitrary customer SQL.
function checkSource(path: string, source: string) {
  const fail = (index: number, message: string) =>
    failures.push(path + ":" + source.slice(0, index).split("\n").length + " " + message);
  const builder =
    /import\s*\{[^}]*?\b(?:timestamp|date)\b[^}]*?\}\s*from\s*["']drizzle-orm\/pg-core["']/g;
  const rawCast = /(?:\$\{[^{}]*\}|\$\d+)\s*(?:::|as\s+)\s*(?:date|timestamptz|timestamp)\b/gi;
  for (const match of source.matchAll(builder)) {
    fail(match.index, "Use a validated temporal column builder");
  }
  for (const match of source.matchAll(rawCast)) {
    fail(match.index, "Validate the parameter before PostgreSQL casts it");
  }
  const assignment =
    /\b\w+_(?:at|until|since|deadline)\s*(?:[<>=]+|is distinct from)\s*\$(?:\{([^}]+)\}|(\d+))/gi;
  for (const match of source.matchAll(assignment)) {
    const [, value, position] = match;
    // The history reader uses direct pg, including a query with two SQL variants.
    // Check the actual parameter at this placeholder in the following binding list.
    if (position && path === "services/audit/src/history/reader.ts") {
      const bindings = source.slice(match.index).match(/,\s*\[([^\[\]]+)\],?\s*\)/);
      const argument = bindings?.[1]?.split(",")[Number(position) - 1]?.trim();
      if (argument && /^instant\([\w.]+\)$/.test(argument)) continue;
    }
    if (value?.startsWith("instantParam(")) continue;
    if (
      value &&
      /^\w+$/.test(value) &&
      new RegExp("const " + value + "\\s*=\\s*(?:\\w+\\s*\\?\\s*)?instantParam\\(").test(
        source.slice(0, match.index),
      )
    )
      continue;
    // DBOS stores both its keyset and its completion cutoff as integer epoch milliseconds.
    if (source.startsWith("::bigint", match.index + match[0].length)) {
      if (path.endsWith("/InspectionRepository.ts") && value === "time") continue;
      if (
        path === "packages/workflow-runtime/src/module/historyRetention.ts" &&
        match[0] === "completed_at < $1"
      )
        continue;
    }
    fail(match.index, "Review the temporal SQL binding " + match[0]);
  }
}

for (const path of globSync(
  [
    "services/*/src/**/*.ts",
    "apps/*/src/**/*.ts",
    "packages/{service-runtime,service-framework,app-sdk,workflow-runtime}/src/**/*.ts",
  ],
  {
    ignore: [
      "**/*.test.ts",
      "**/*.spec.ts",
      "**/__tests__/**",
      "**/generated/**",
      "**/__generated__/**",
    ],
  },
)) {
  const source = readFileSync(path, "utf8");
  checkSource(path, source);
  if (!path.includes("/models/") || !source.includes("drizzle-orm")) continue;
  const exports = await import(pathToFileURL(path).href);
  for (const [name, model] of Object.entries(exports)) {
    if (!is(model, Table) && !is(model, View)) continue;
    if (seen.has(model)) continue;
    seen.add(model);
    const columns = is(model, Table) ? getTableColumns(model) : getViewSelectedFields(model);
    for (const [field, column] of Object.entries(columns) as [string, PgColumn][]) {
      checkColumn(path + " " + name + "." + field, column);
    }
  }
}
assert(count > 0, "No temporal models found");
assert.equal(failures.length, 0, "Invalid temporal contracts:\n" + failures.join("\n"));
console.log("Verified " + count + " temporal columns in service and App models");
