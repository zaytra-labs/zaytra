import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { globSync } from "glob";
import { isPublicDocument, splitCode, wikiLinkTargets } from "./canonical.js";

/**
 * Delivery of the platform specs to customer projects (`specs/docs/adrs/framework-distribution.md`,
 * section "Specifications").
 *
 * The `zaytra` package carries `dist/specs/`: the rules (`AGENTS.md`, `docs/AGENTS.md`), the
 * frontmatter schema, every canonical spec of the monorepo and the documents of `specs/docs/` with
 * `distribution: public`, with the paths of the monorepo. `zaytra specs sync` writes the rules and the
 * schema to the same paths in the project, and the specs and documents to `specs/system/`, rewriting
 * their wiki links into the system layer.
 */

/** Directory of the delivered specs inside the `zaytra` package. */
export const PACKAGE_SPECS_DIR = join("dist", "specs");

/** Managed files that the project commits; written only by `zaytra specs sync`. */
export const MANAGED_RULES = ["specs/AGENTS.md", "specs/docs/AGENTS.md"] as const;
export const MANAGED_SCHEMA_DIR = "specs/schema";
export const SYSTEM_DIR = "specs/system";

function files(root: string, pattern: string, ignore: string[] = []): string[] {
  return existsSync(root)
    ? globSync(pattern, { cwd: root, nodir: true, dot: false, ignore, posix: true }).sort()
    : [];
}

function normalizeTarget(target: string): string {
  return /\.(md|json)$/.test(target) ? target : `${target}.md`;
}

/**
 * Removes the wiki links of a delivered file whose target is not delivered: a relation entry in the
 * frontmatter is dropped (and its key when no entry is left), a link in the text becomes its label
 * or the name of the document. Code is kept as it is.
 */
export function dropUndeliveredLinks(
  content: string,
  delivered: (target: string) => boolean,
): string {
  const keep = (target: string) => delivered(normalizeTarget(target.split("#", 1)[0]!));
  let body = content;
  let frontmatter = "";
  const match = content.match(/^---\n([\s\S]*?)\n---\n/);
  if (match) {
    body = content.slice(match[0].length);
    // Drop relation entries to undelivered files, and a key whose entries were all dropped.
    const lines: string[] = [];
    let key: { index: number; kept: number; dropped: number } | undefined;
    const closeKey = () => {
      if (key && key.kept === 0 && key.dropped > 0) {
        lines.splice(key.index, 1);
      }
    };
    for (const line of match[1]!.split("\n")) {
      const entry = line.match(/^\s*-\s+"?\[\[([^\]|#]+)[^\]]*\]\]"?\s*$/);
      if (entry) {
        if (keep(entry[1]!)) {
          lines.push(line);
          if (key) {
            key.kept += 1;
          }
        } else if (key) {
          key.dropped += 1;
        }
        continue;
      }
      if (/^\S/.test(line)) {
        closeKey();
        key = /^[\w-]+:\s*$/.test(line) ? { index: lines.length, kept: 0, dropped: 0 } : undefined;
      } else if (key) {
        key.kept += 1;
      }
      lines.push(line);
    }
    closeKey();
    frontmatter = `---\n${lines.join("\n")}\n---\n`;
  }
  const text = splitCode(body)
    .map((segment, index) =>
      index % 2 === 1
        ? segment
        : segment.replace(
            /\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g,
            (link, target: string, label?: string) =>
              keep(target) ? link : label || target.split("#", 1)[0]!.split("/").pop()!,
          ),
    )
    .join("");
  return frontmatter + text;
}

/**
 * Writes `dist/specs/` of the `zaytra` package from the monorepo `specs/`. Links to documents that
 * are not delivered are dropped from the delivered copies, and every link left must resolve inside
 * the package. Returns the written files relative to `outDir`.
 */
export function packagePlatformSpecs(rootDir: string, outDir: string): string[] {
  const specsDir = join(rootDir, "specs");
  const paths = [
    "AGENTS.md",
    "docs/AGENTS.md",
    ...files(specsDir, "schema/**/*"),
    ...files(specsDir, "canonical/**/*.md"),
    ...files(specsDir, "docs/**/*.md", ["docs/AGENTS.md"]).filter((path) =>
      isPublicDocument(readFileSync(join(specsDir, path), "utf8")),
    ),
  ].sort();
  const delivered = new Set(paths.map((path) => `specs/${path}`));
  const isDelivered = (target: string) => delivered.has(target);
  rmSync(outDir, { recursive: true, force: true });
  for (const path of paths) {
    const target = join(outDir, path);
    mkdirSync(dirname(target), { recursive: true });
    if (/^(canonical|docs)\/.+\.md$/.test(path) && path !== "docs/AGENTS.md") {
      writeFileSync(
        target,
        dropUndeliveredLinks(readFileSync(join(specsDir, path), "utf8"), isDelivered),
      );
    } else {
      cpSync(join(specsDir, path), target);
    }
  }
  const broken = paths
    .filter((path) => path.endsWith(".md"))
    .flatMap((path) =>
      wikiLinkTargets(readFileSync(join(outDir, path), "utf8"))
        .filter((target) => !isDelivered(normalizeTarget(target)))
        .map((target) => `specs/${path} -> ${target}`),
    );
  if (broken.length > 0) {
    throw new Error(
      `Delivered specs link to files that are not delivered:\n  ${broken.join("\n  ")}`,
    );
  }
  return paths;
}

/** Points the wiki links of a delivered spec or document into the system layer. */
export function rewriteSystemLinks(content: string): string {
  // `specs/docs/AGENTS.md` is a rules file: it stays at the same path in every project.
  return content.replace(
    /\[\[specs\/(canonical|docs)\/(?!AGENTS(?:\.md)?[\]|#])/g,
    "[[specs/system/$1/",
  );
}

/**
 * What `zaytra specs sync` writes: project path → content. The rules files and the schema are
 * delivered unchanged, the specs and documents with their links rewritten.
 */
export function plannedSpecFiles(packageSpecsDir: string): Map<string, string> {
  if (!existsSync(join(packageSpecsDir, "AGENTS.md"))) {
    throw new Error(
      `The installed zaytra has no ${PACKAGE_SPECS_DIR}/; install a zaytra version that delivers specs`,
    );
  }
  const planned = new Map<string, string>();
  const read = (path: string) => readFileSync(join(packageSpecsDir, path), "utf8");
  planned.set("specs/AGENTS.md", read("AGENTS.md"));
  planned.set("specs/docs/AGENTS.md", read("docs/AGENTS.md"));
  for (const path of files(packageSpecsDir, "schema/**/*")) {
    planned.set(`specs/${path}`, read(path));
  }
  for (const path of files(packageSpecsDir, "{canonical,docs}/**/*.md", ["docs/AGENTS.md"])) {
    planned.set(`${SYSTEM_DIR}/${path}`, rewriteSystemLinks(read(path)));
  }
  return planned;
}

/** Files that only `zaytra specs sync` owns: the schema and the system layer. */
function ownedFiles(rootDir: string): string[] {
  return [
    ...files(join(rootDir, MANAGED_SCHEMA_DIR), "**/*").map(
      (path) => `${MANAGED_SCHEMA_DIR}/${path}`,
    ),
    ...files(join(rootDir, SYSTEM_DIR), "**/*").map((path) => `${SYSTEM_DIR}/${path}`),
  ];
}

export interface SyncResult {
  readonly written: readonly string[];
  readonly removed: readonly string[];
  readonly unchanged: number;
}

/** `zaytra specs sync`: makes the managed files and `specs/system/` equal to the installed `zaytra`. */
export interface SyncOptions {
  /**
   * Writes only `specs/system/`, which is not committed, and leaves the committed rules and schema
   * alone, so `zaytra specs validate` still reports an edit to them. Used after installing and in CI.
   */
  readonly systemOnly?: boolean;
}

export function syncSpecs(
  rootDir: string,
  packageSpecsDir: string,
  options: SyncOptions = {},
): SyncResult {
  const inScope = (path: string) => !options.systemOnly || path.startsWith(`${SYSTEM_DIR}/`);
  const planned = new Map([...plannedSpecFiles(packageSpecsDir)].filter(([path]) => inScope(path)));
  const removed = ownedFiles(rootDir).filter((path) => inScope(path) && !planned.has(path));
  for (const path of removed) {
    rmSync(join(rootDir, path), { force: true });
  }
  const written: string[] = [];
  let unchanged = 0;
  for (const [path, content] of planned) {
    const target = join(rootDir, path);
    if (existsSync(target) && readFileSync(target, "utf8") === content) {
      unchanged += 1;
      continue;
    }
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
    written.push(path);
  }
  for (const directory of [join(rootDir, "specs", "canonical"), join(rootDir, "specs", "docs")]) {
    mkdirSync(directory, { recursive: true });
  }
  return { written, removed, unchanged };
}

/**
 * Differences between the project and the installed `zaytra`: changed or missing managed files and
 * files in `specs/schema/` or `specs/system/` that the package does not deliver.
 */
export function managedSpecDrift(rootDir: string, packageSpecsDir: string): string[] {
  const planned = plannedSpecFiles(packageSpecsDir);
  const drift: string[] = [];
  for (const [path, content] of planned) {
    const target = join(rootDir, path);
    if (!existsSync(target)) {
      drift.push(`${path} is missing`);
    } else if (readFileSync(target, "utf8") !== content) {
      drift.push(`${path} differs`);
    }
  }
  for (const path of ownedFiles(rootDir)) {
    if (!planned.has(path)) {
      drift.push(`${path} is not delivered by zaytra`);
    }
  }
  return drift;
}

export function assertManagedSpecs(rootDir: string, packageSpecsDir: string, version: string) {
  const drift = managedSpecDrift(rootDir, packageSpecsDir);
  if (drift.length > 0) {
    const shown = drift.slice(0, 5).join(", ");
    const more = drift.length > 5 ? ` and ${drift.length - 5} more` : "";
    throw new Error(
      `managed specs do not match zaytra ${version}: ${shown}${more}. These files are read-only; ` +
        "run zaytra specs sync",
    );
  }
}
