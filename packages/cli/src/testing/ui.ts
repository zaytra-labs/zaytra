import { readFileSync } from "node:fs";
import { join } from "node:path";
import { globSync } from "glob";
import ts from "typescript";
import type {
  RuntimeTestResult,
  ScannedTestFile,
  TestingConfig,
  UiCoverage,
  UiScenario,
} from "./types.js";

// Only inspect documentation attached to source declarations or at the file boundary.
// TypeScript locates the comments so strings, JSX text and examples in tests cannot add requirements.
function readTags(file: string, text: string, issues: string[]) {
  const declarations: UiScenario[] = [];
  let reason: string | undefined;
  if (!text.includes("@e2e")) {
    return { declarations, reason };
  }
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
  function visit(node: ts.Node) {
    const header =
      node === source.statements[0] ||
      (!source.statements.length && node === source.endOfFileToken);
    if (
      header ||
      ts.isFunctionDeclaration(node) ||
      ts.isVariableStatement(node) ||
      ts.isClassDeclaration(node) ||
      ts.isMethodDeclaration(node)
    ) {
      for (const range of ts.getLeadingCommentRanges(text, node.pos) ?? []) {
        if (!text.startsWith("/**", range.pos)) {
          continue;
        }
        const lines = text.slice(range.pos + 3, range.end - 2).split(/\r?\n/);
        const first = source.getLineAndCharacterOfPosition(range.pos).line + 1;
        let scope: string | undefined;
        if (!header && ts.isVariableStatement(node)) {
          scope = node.declarationList.declarations[0]?.name.getText(source);
        } else if (
          !header &&
          (ts.isClassDeclaration(node) ||
            ts.isMethodDeclaration(node) ||
            ts.isFunctionDeclaration(node))
        ) {
          scope = node.name?.getText(source);
        }
        for (const [index, raw] of lines.entries()) {
          const tag = raw.replace(/^\s*\*?\s*/, "").trimEnd();
          if (!tag.startsWith("@e2e")) {
            continue;
          }
          const line = first + index;
          const location = file + ":" + line;
          const group = tag.match(/^@e2eScope\s+(.+)$/);
          if (group) {
            scope = group[1];
            continue;
          }
          const ignore = tag.match(/^@e2eIgnore\s+(.+)$/);
          if (ignore && header) {
            reason = ignore[1];
            continue;
          }
          const match = tag.match(/^@e2e\s+(?:(SC-[a-z0-9]{4})|(UI-[a-z0-9]{4})\s+[—-]\s+(.+))$/);
          if (!match) {
            issues.push(location + ": invalid UI tag " + tag);
            continue;
          }
          declarations.push({
            file,
            line,
            scope,
            id: match[1] ?? match[2]!,
            title: match[3] ?? "",
          });
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  ts.forEachChild(source, visit);
  if (reason && declarations.length) {
    issues.push(file + ": @e2eIgnore conflicts with @e2e");
  }
  return { declarations, reason };
}

export function isBrowser(file: ScannedTestFile) {
  return (
    file.layer === "e2e" &&
    file.layout?.status === "canonical" &&
    file.layout.category === "browser"
  );
}

export function analyzeUi(
  root: string,
  canonical: ReadonlyMap<string, string>,
  files: readonly ScannedTestFile[],
  results: readonly RuntimeTestResult[],
  config: TestingConfig,
): UiCoverage {
  const issues: string[] = [];
  const ignored: { file: string; reason: string }[] = [];
  const undeclaredPages: string[] = [];
  const declarations: UiScenario[] = [];
  const local = new Map<string, string>();
  const paths = globSync(["admin/src/**/*.{ts,tsx}", "{apps,packages}/*/src/**/*.{ts,tsx}"], {
    cwd: root,
    nodir: true,
    posix: true,
    ignore: [
      "**/{node_modules,dist,build,coverage,.next*,__tests__,__generated__,generated}/**",
      "**/*.{test,spec,d,generated}.{ts,tsx}",
    ],
  }).toSorted();
  for (const file of paths) {
    const tags = readTags(file, readFileSync(join(root, file), "utf8"), issues);
    if (tags.reason) {
      ignored.push({ file, reason: tags.reason });
    } else if (!tags.declarations.length && file.endsWith("/page.tsx")) {
      undeclaredPages.push(file);
    }
    for (const entry of tags.declarations) {
      const location = file + ":" + entry.line;
      if (entry.id.startsWith("SC-")) {
        const title = canonical.get(entry.id);
        if (!title) {
          issues.push(location + ": unknown or retired scenario " + entry.id);
        }
        declarations.push({ ...entry, title: title ?? "" });
      } else {
        const previous = local.get(entry.id);
        if (previous) {
          issues.push(location + ": duplicate " + entry.id + " declared at " + previous);
        }
        local.set(entry.id, location);
        declarations.push(entry);
      }
    }
  }

  const links = new Map<string, { file: string; title: string }[]>();
  for (const file of files) {
    const browser = isBrowser(file);
    for (const test of file.tests) {
      if (test.empty) {
        continue;
      }
      if (test.ui && (!browser || !test.ui.length)) {
        issues.push(
          file.path + ": ui requires literal IDs in a canonical browser test: " + test.title,
        );
      }
      if (!browser) {
        continue;
      }
      for (const id of test.ui ?? []) {
        if (!local.has(id)) {
          issues.push(file.path + ": unknown UI scenario " + id);
        }
      }
      for (const id of new Set([...test.scenarios, ...(test.ui ?? [])])) {
        const matches = links.get(id) ?? [];
        matches.push({ file: file.path, title: test.title });
        links.set(id, matches);
      }
    }
  }
  const items = declarations.map((entry) => {
    const tests = links.get(entry.id) ?? [];
    const covered = tests.some((test) =>
      (config.requiredModes?.[test.file] ?? ["default"]).every((mode) => {
        const evidence = results.filter(
          (result) =>
            result.file.replaceAll("\\", "/") === test.file &&
            result.title === test.title &&
            (result.mode ?? "default") === mode &&
            (entry.id.startsWith("UI-") ? result.ui : result.scenarios)?.includes(entry.id),
        );
        return evidence.length > 0 && evidence.every((result) => result.status === "passed");
      }),
    );
    return { ...entry, tests, covered };
  });
  return { items, issues, ignored, undeclaredPages };
}
