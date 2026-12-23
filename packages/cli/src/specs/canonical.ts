import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { globSync } from "glob";
import { parse as parseYaml } from "yaml";
import { E2E_DIR, E2E_IGNORE, E2E_TEST_MATCH, UNIT_TEST_MATCH } from "../e2e-conventions.js";
import { collectTestLinks } from "./test-links.js";

/**
 * Executable specifications of a Zaytra project, with the same rules in the framework monorepo and
 * in a customer project (`specs/AGENTS.md`).
 *
 * A project has two layers. The project layer is `specs/canonical/`: the platform in the monorepo,
 * the product in a customer project. The system layer is `specs/system/canonical/`: the platform
 * specs written by `zaytra specs sync` from the installed `zaytra`, empty in the monorepo. IDs are
 * unique within a layer; a project spec references a system spec with the `zaytra:` prefix, and an
 * unqualified reference inside the system layer stays in that layer.
 */

export type SpecStatus = "verified" | "failed" | "degraded" | "retired";

export interface SpecLayer {
  readonly name: "project" | "system";
  /** Prefix of qualified spec, requirement and scenario IDs of the layer. */
  readonly prefix: string;
  /** Directory of the layer's canonical specs relative to the project root. */
  readonly directory: string;
}

export const SYSTEM_PREFIX = "zaytra:";

export const PROJECT_LAYER: SpecLayer = Object.freeze({
  name: "project",
  prefix: "",
  directory: "specs/canonical",
});

export const SYSTEM_LAYER: SpecLayer = Object.freeze({
  name: "system",
  prefix: SYSTEM_PREFIX,
  directory: "specs/system/canonical",
});

interface SpecInclude {
  spec: string;
  ref: string;
}

interface Frontmatter {
  id: string;
  type: string;
  title: string;
  status?: SpecStatus;
  service?: string;
  api?: string[];
  tags?: string[];
  includes?: SpecInclude[];
  implementation?: string[];
}

export interface ScenarioEntry {
  readonly id: string;
  readonly title: string;
}

interface RequirementBlock {
  id: string;
  text: string;
  scenarioIds: string[];
  scenarios: ScenarioEntry[];
}

export interface CanonicalSpec {
  /** Absolute path of the file. */
  readonly path: string;
  readonly content: string;
  readonly frontmatter: Frontmatter;
  readonly layer: SpecLayer;
  /** ID qualified with the layer prefix: `u5k2` in the project layer, `zaytra:u5k2` in the system one. */
  readonly key: string;
  readonly requirements: RequirementBlock[];
}

interface ComposedRequirement extends RequirementBlock {
  owner: CanonicalSpec;
}

export interface SpecsSummary {
  readonly specs: number;
  readonly requirements: number;
  readonly scenarios: number;
  readonly systemSpecs: number;
}

const REQUIREMENT_ID = /^BR-[a-z0-9]{4}$/;
const SCENARIO_ID = /^SC-[a-z0-9]{4}$/;
const SHORT_ID = /^[a-z0-9]{4}$/;
const SPEC_STATUSES: ReadonlySet<SpecStatus> = new Set([
  "verified",
  "failed",
  "degraded",
  "retired",
]);
const FORBIDDEN_RFC_KEYWORD = /\b(?:MUST|SHALL|SHOULD|MAY|REQUIRED|RECOMMENDED|OPTIONAL)\b/;
const NON_LATIN_LETTER = /[^\P{L}\p{Script=Latin}]/u;
const FRONTMATTER = /^---\n([\s\S]*?)\n---\n/;

function fail(message: string): never {
  throw new Error(message);
}

function display(rootDir: string, path: string): string {
  return relative(rootDir, path);
}

/** YAML frontmatter of a Markdown file, or undefined when the file has none. */
export function readFrontmatter(content: string): Record<string, unknown> | undefined {
  const match = content.match(FRONTMATTER);
  if (!match) {
    return undefined;
  }
  const parsed = parseYaml(match[1]!) as unknown;
  return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : undefined;
}

/** Scenario IDs that the text of a spec declares. */
export function specScenarioIds(content: string): string[] {
  return [...content.matchAll(/^#### (SC-[a-z0-9]{4})\b/gm)].map((match) => match[1]!);
}

function sectionBody(content: string, heading: string): string | undefined {
  const pattern = new RegExp(`^## ${heading}\\s*$`, "m");
  const match = pattern.exec(content);
  if (!match) {
    return undefined;
  }
  const start = match.index + match[0].length;
  const remaining = content.slice(start);
  const nextHeading = /^## (?!#)/m.exec(remaining);
  const end = nextHeading ? start + nextHeading.index : content.length;
  return content.slice(start, end).trim();
}

function validateScenarioSyntax(text: string, source: string): void {
  const headings = [...text.matchAll(/^#### (SC-[a-z0-9]{4})\b.*$/gm)];
  for (const [index, heading] of headings.entries()) {
    const scenarioId = heading[1];
    const start = heading.index + heading[0].length;
    const end = headings[index + 1]?.index ?? text.length;
    const body = text.slice(start, end);
    if (/^-\s+(?:\*\*)?(?:GIVEN|WHEN|THEN|AND|BUT)(?:\*\*)?(?:\s|$)/im.test(body)) {
      fail(`${source}: ${scenarioId} must use prose instead of Gherkin steps`);
    }
    const description = body.split(/^\s*(?:Evidence:|Evidence status:)/m, 1)[0]!.trim();
    if (!description || /^[-#]/m.test(description)) {
      fail(`${source}: ${scenarioId} must contain a prose description`);
    }
  }
}

function parseRequirements(body: string, source: string): RequirementBlock[] {
  if (!body.trim()) {
    return [];
  }
  // A heading with a malformed ID is not matched below and would otherwise surface as a misleading
  // error about the previous scenario.
  for (const heading of body.matchAll(/^#{3,4} ((?:BR|SC)-\S+)/gm)) {
    if (!/^(?:BR|SC)-[a-z0-9]{4}$/.test(heading[1]!)) {
      fail(`${source}: invalid ID '${heading[1]}', expected four characters [a-z0-9]`);
    }
  }
  const headings = [...body.matchAll(/^### (BR-[a-z0-9]{4})\b.*$/gm)];
  if (headings.length === 0) {
    fail(`${source}: requirements section has no BR-* headings`);
  }
  if (body.slice(0, headings[0]!.index).trim()) {
    fail(`${source}: content before the first requirement is not allowed`);
  }
  return headings.map((heading, index) => {
    const id = heading[1]!;
    if (!REQUIREMENT_ID.test(id)) {
      fail(`${source}: invalid requirement ID '${id}'`);
    }
    const start = heading.index;
    const end = headings[index + 1]?.index ?? body.length;
    const text = body.slice(start, end).trim();
    const scenarios = [...text.matchAll(/^#### (SC-[a-z0-9]{4})(?:\s+[—-]\s+(.*))?$/gm)].map(
      (scenario) => ({
        id: scenario[1]!,
        title: (scenario[2] ?? "").trim(),
      }),
    );
    const scenarioIds = scenarios.map((scenario) => scenario.id);
    if (scenarioIds.length === 0) {
      fail(`${source}: ${id} must contain at least one scenario`);
    }
    for (const scenarioId of scenarioIds) {
      if (!SCENARIO_ID.test(scenarioId)) {
        fail(`${source}: invalid scenario ID '${scenarioId}'`);
      }
    }
    validateScenarioSyntax(text, source);
    return { id, text, scenarioIds, scenarios };
  });
}

function parseCanonicalSpec(rootDir: string, path: string, layer: SpecLayer): CanonicalSpec {
  const source = display(rootDir, path);
  const content = readFileSync(path, "utf8");
  if (!FRONTMATTER.test(content)) {
    fail(`${source}: missing YAML frontmatter`);
  }
  const frontmatter = readFrontmatter(content) as Frontmatter | undefined;
  if (!frontmatter) {
    fail(`${source}: invalid YAML frontmatter`);
  }
  for (const field of ["id", "type", "title"] as const) {
    if (!frontmatter[field]) {
      fail(`${source}: missing frontmatter field '${field}'`);
    }
  }
  frontmatter.id = String(frontmatter.id);
  if (!SHORT_ID.test(frontmatter.id)) {
    fail(`${source}: invalid canonical specification ID`);
  }
  if (frontmatter.implementation !== undefined && !Array.isArray(frontmatter.implementation)) {
    fail(`${source}: implementation must be an array`);
  }
  const body = sectionBody(content, "Requirements");
  const requirements = body === undefined ? [] : parseRequirements(body, source);
  return {
    path,
    content,
    frontmatter,
    layer,
    key: `${layer.prefix}${frontmatter.id}`,
    requirements,
  };
}

function markdownFiles(rootDir: string, pattern: string, ignore: string[] = []): string[] {
  return globSync(pattern, { cwd: rootDir, absolute: true, nodir: true, ignore }).sort();
}

/** Canonical specs of both layers; the system layer is empty when `specs/system/` is absent. */
export function loadCanonicalSpecs(rootDir: string): CanonicalSpec[] {
  return [PROJECT_LAYER, SYSTEM_LAYER].flatMap((layer) =>
    markdownFiles(rootDir, `${layer.directory}/**/*.md`).map((path) =>
      parseCanonicalSpec(rootDir, path, layer),
    ),
  );
}

/** Key of the spec that an include of `owner` points to, by the layer rules. */
export function includeKey(owner: CanonicalSpec, include: SpecInclude): string {
  const reference = String(include.spec);
  if (reference.startsWith(SYSTEM_PREFIX)) {
    return reference;
  }
  return `${owner.layer.prefix}${reference}`;
}

function wikiLinkTarget(link: string, source: string): string {
  const match = link.match(/^\[\[([^\]]+)\]\]$/);
  if (!match) {
    fail(`${source}: invalid wiki link '${link}'`);
  }
  return match[1]!.split("|", 1)[0]!.split("#", 1)[0]!;
}

/** Splits Markdown into prose (even indexes) and code (odd indexes): fences and inline code. */
export function splitCode(content: string): string[] {
  return content.split(/(```[\s\S]*?```|`[^`\n]*`)/);
}

/** Wiki link targets in the prose of a Markdown file, without `#heading` and `|label`. */
export function wikiLinkTargets(content: string): string[] {
  return splitCode(content)
    .filter((_, index) => index % 2 === 0)
    .flatMap((prose) => [...prose.matchAll(/\[\[([^\]|#]+)/g)].map((match) => match[1]!));
}

function linkCandidate(rootDir: string, target: string): string {
  return resolve(
    rootDir,
    target.endsWith(".md") || target.endsWith(".json") ? target : `${target}.md`,
  );
}

/**
 * Wiki links of the project's own specs and of the delivered platform layer in `specs/system/`,
 * which must resolve inside the project. Documentation follows `specs/docs/AGENTS.md`.
 */
function validateWikiLinks(rootDir: string): void {
  for (const path of markdownFiles(rootDir, "specs/system/**/*.md")) {
    for (const target of wikiLinkTargets(readFileSync(path, "utf8"))) {
      if (!existsSync(linkCandidate(rootDir, target))) {
        fail(
          `${display(rootDir, path)}: broken wiki link '${target}' in the platform specs; run zaytra specs sync`,
        );
      }
    }
  }
  const paths = markdownFiles(rootDir, "specs/**/*.md", [
    "specs/AGENTS.md",
    "specs/docs/**",
    "specs/system/**",
  ]);
  for (const path of paths) {
    const content = readFileSync(path, "utf8");
    for (const match of content.matchAll(/\[\[([^\]]+)\]\]/g)) {
      const target = match[1]!.split("|", 1)[0]!.split("#", 1)[0]!;
      if (!target) {
        continue;
      }
      const candidate = linkCandidate(rootDir, target);
      if (!candidate.startsWith(`${rootDir}/`) || !existsSync(candidate)) {
        fail(
          `${display(rootDir, path)}: broken wiki link '${target}'` +
            (target.startsWith("specs/system/") ? "; run zaytra specs sync" : ""),
        );
      }
    }
  }
}

function markdownProse(content: string): string {
  return content
    .replace(/^---\n[\s\S]*?\n---\n/, "")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/`[^`]*`/g, "")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\[\[([^\]|]+)\|?([^\]]*)\]\]/g, "$2")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/(?:BR|SC)-[a-z0-9]{4}/g, "");
}

function validateForbiddenNormativeKeywords(rootDir: string): void {
  for (const path of markdownFiles(rootDir, `${PROJECT_LAYER.directory}/**/*.md`)) {
    const match = FORBIDDEN_RFC_KEYWORD.exec(markdownProse(readFileSync(path, "utf8")));
    if (match) {
      fail(
        `${display(rootDir, path)}: uppercase keyword '${match[0]}' is not allowed; ` +
          "use lowercase 'must' or 'must not'",
      );
    }
  }
}

function validateDocumentLanguage(rootDir: string): void {
  for (const path of markdownFiles(rootDir, "specs/**/*.md", ["specs/system/**"])) {
    const content = readFileSync(path, "utf8");
    const match = NON_LATIN_LETTER.exec(content);
    if (match) {
      const line = content.slice(0, match.index).split("\n").length;
      fail(
        `${display(rootDir, path)}:${line}: non-English letter '${match[0]}'; specs must be written in English`,
      );
    }
  }
}

function assertUnique(values: Iterable<[string, string]>, kind: string): void {
  const seen = new Map<string, string>();
  for (const [id, source] of values) {
    const previous = seen.get(id);
    if (previous) {
      fail(`duplicate ${kind} '${id}' in ${previous} and ${source}`);
    }
    seen.set(id, source);
  }
}

function validateUniqueness(rootDir: string, specs: readonly CanonicalSpec[]): void {
  assertUnique(
    specs.map((spec) => [spec.key, display(rootDir, spec.path)] as [string, string]),
    "specification ID",
  );
  assertUnique(
    specs.flatMap((spec) =>
      spec.requirements.map(
        (rule) =>
          [`${spec.layer.prefix}${rule.id}`, display(rootDir, spec.path)] as [string, string],
      ),
    ),
    "requirement ID",
  );
  assertUnique(
    specs.flatMap((spec) =>
      spec.requirements.flatMap((rule) =>
        rule.scenarioIds.map(
          (scenarioId) =>
            [`${spec.layer.prefix}${scenarioId}`, display(rootDir, spec.path)] as [string, string],
        ),
      ),
    ),
    "scenario ID",
  );
}

function composeRequirements(
  spec: CanonicalSpec,
  specsByKey: ReadonlyMap<string, CanonicalSpec>,
  rootDir: string,
  stack: string[] = [],
  result = new Map<string, ComposedRequirement>(),
): Map<string, ComposedRequirement> {
  if (stack.includes(spec.key)) {
    fail(`composition cycle: ${[...stack, spec.key].join(" -> ")}`);
  }
  const nextStack = [...stack, spec.key];
  for (const include of spec.frontmatter.includes ?? []) {
    const included = specsByKey.get(includeKey(spec, include));
    if (!included) {
      fail(`${display(rootDir, spec.path)}: included spec ${include.spec} does not exist`);
    }
    composeRequirements(included, specsByKey, rootDir, nextStack, result);
  }
  for (const requirement of spec.requirements) {
    const key = `${spec.layer.prefix}${requirement.id}`;
    const previous = result.get(key);
    if (previous && previous.owner.key !== spec.key) {
      fail(
        `${display(rootDir, spec.path)}: composed requirement ${key} conflicts with ${display(rootDir, previous.owner.path)}`,
      );
    }
    result.set(key, { ...requirement, owner: spec });
  }
  return result;
}

function collectCompositionSources(
  spec: CanonicalSpec,
  specsByKey: ReadonlyMap<string, CanonicalSpec>,
  result = new Map<string, CanonicalSpec>(),
): Map<string, CanonicalSpec> {
  if (result.has(spec.key)) {
    return result;
  }
  result.set(spec.key, spec);
  for (const include of spec.frontmatter.includes ?? []) {
    collectCompositionSources(specsByKey.get(includeKey(spec, include))!, specsByKey, result);
  }
  return result;
}

function validateComposition(rootDir: string, specs: readonly CanonicalSpec[]): void {
  const specsByKey = new Map(specs.map((spec) => [spec.key, spec]));
  for (const spec of specs) {
    const source = display(rootDir, spec.path);
    if (spec.frontmatter.includes !== undefined && !Array.isArray(spec.frontmatter.includes)) {
      fail(`${source}: includes must be an array`);
    }
    for (const include of spec.frontmatter.includes ?? []) {
      if (!include?.spec || !include.ref) {
        fail(`${source}: invalid include entry`);
      }
      const reference = String(include.spec);
      if (
        reference.startsWith(SYSTEM_PREFIX) &&
        !SHORT_ID.test(reference.slice(SYSTEM_PREFIX.length))
      ) {
        fail(`${source}: invalid qualified spec reference '${reference}'`);
      }
      const included = specsByKey.get(includeKey(spec, include));
      if (!included) {
        fail(
          reference.startsWith(SYSTEM_PREFIX) && spec.layer === PROJECT_LAYER
            ? `${source}: included spec ${reference} does not exist in specs/system/; run zaytra specs sync`
            : `${source}: included spec ${reference} does not exist`,
        );
      }
      if (resolve(included.path) !== linkCandidate(rootDir, wikiLinkTarget(include.ref, source))) {
        fail(`${source}: include ${reference} ref points to a different spec`);
      }
    }
    composeRequirements(spec, specsByKey, rootDir);
  }
}

/** Scenario IDs that the tests of the project name. */
export function projectTestLinks(rootDir: string): Set<string> {
  const links = new Set<string>();
  const options = { cwd: rootDir, absolute: true, nodir: true, ignore: E2E_IGNORE };
  const paths = [
    ...globSync(UNIT_TEST_MATCH, options),
    // Playwright includes dotfiles and hidden directories when matching project E2E tests.
    ...globSync(`${E2E_DIR}/${E2E_TEST_MATCH}`, { ...options, dot: true }),
  ];
  for (const path of paths) {
    collectTestLinks(path, links);
  }
  return links;
}

function validateTestLinks(rootDir: string, specs: readonly CanonicalSpec[]): void {
  const verified = specs.filter((spec) => spec.frontmatter.status === "verified");
  if (verified.length === 0) {
    return;
  }
  const links = projectTestLinks(rootDir);
  for (const spec of verified) {
    for (const requirement of spec.requirements) {
      for (const scenarioId of requirement.scenarioIds) {
        if (!links.has(scenarioId)) {
          fail(`${display(rootDir, spec.path)}: verified scenario ${scenarioId} has no test link`);
        }
      }
    }
  }
}

function validateImplementationPaths(rootDir: string, specs: readonly CanonicalSpec[]): void {
  for (const spec of specs) {
    for (const entry of spec.frontmatter.implementation ?? []) {
      const path = resolve(rootDir, String(entry));
      if (!path.startsWith(`${rootDir}/`) || !existsSync(path)) {
        fail(`${display(rootDir, spec.path)}: implementation path '${entry}' does not exist`);
      }
    }
  }
}

export interface SpecUnit {
  readonly kind: "service" | "app";
  readonly name: string;
  /** Composition spec of the unit relative to the project root. */
  readonly spec: string;
}

/** Path of the composition spec of a service or an App. */
export function compositionSpecPath(kind: SpecUnit["kind"], name: string): string {
  return kind === "service"
    ? `${PROJECT_LAYER.directory}/services/${name}/index.md`
    : `${PROJECT_LAYER.directory}/apps/${name}/index.md`;
}

function isDirectory(path: string): boolean {
  return existsSync(path) && statSync(path).isDirectory();
}

/** Services (`services/<name>/src/`) and Apps (`apps/<code>/app.manifest.ts`) of the project. */
export function specUnits(rootDir: string): SpecUnit[] {
  const units: SpecUnit[] = [];
  const list = (directory: string) =>
    isDirectory(join(rootDir, directory))
      ? readdirSync(join(rootDir, directory), { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => entry.name)
          .sort()
      : [];
  for (const name of list("services")) {
    if (isDirectory(join(rootDir, "services", name, "src"))) {
      units.push({ kind: "service", name, spec: compositionSpecPath("service", name) });
    }
  }
  for (const code of list("apps")) {
    if (existsSync(join(rootDir, "apps", code, "app.manifest.ts"))) {
      units.push({ kind: "app", name: code, spec: compositionSpecPath("app", code) });
    }
  }
  return units;
}

export function missingCompositionSpecs(rootDir: string): SpecUnit[] {
  return specUnits(rootDir).filter((unit) => !existsSync(join(rootDir, unit.spec)));
}

function validateCompositionSpecs(rootDir: string): void {
  const missing = missingCompositionSpecs(rootDir);
  if (missing.length > 0) {
    fail(
      `missing composition specs: ${missing
        .map(
          (unit) =>
            `${unit.kind === "service" ? "services" : "apps"}/${unit.name} needs ${unit.spec}`,
        )
        .join(", ")}`,
    );
  }
}

/** Documents of `specs/docs/` delivered to customer projects. */
export function isPublicDocument(content: string): boolean {
  return readFrontmatter(content)?.distribution === "public";
}

function docLinkTargets(content: string): string[] {
  const prose = content.replace(/```[\s\S]*?```/g, "").replace(/`[^`]*`/g, "");
  return [...prose.matchAll(/\[\[(specs\/docs\/[^\]|#]+)/g)].map((match) =>
    match[1]!.replace(/\.md$/, ""),
  );
}

/** A public document must not link to a document that is not delivered. */
function validatePublicDocuments(rootDir: string): void {
  for (const path of markdownFiles(rootDir, "specs/docs/**/*.md")) {
    const content = readFileSync(path, "utf8");
    // The changeset check reads this key without a YAML parser: whatever YAML spelling declares
    // the key, the frontmatter must also contain the line `distribution: public` exactly.
    const frontmatter = readFrontmatter(content);
    if (frontmatter && Object.hasOwn(frontmatter, "distribution")) {
      const raw = FRONTMATTER.exec(content)?.[1] ?? "";
      if (frontmatter.distribution !== "public" || !/^distribution: public$/m.test(raw)) {
        fail(
          `${display(rootDir, path)}: write the distribution key exactly as 'distribution: public'`,
        );
      }
    }
    if (!isPublicDocument(content)) {
      continue;
    }
    for (const target of docLinkTargets(content)) {
      if (target === "specs/docs/AGENTS") {
        continue;
      }
      const candidate = join(rootDir, `${target}.md`);
      if (existsSync(candidate) && !isPublicDocument(readFileSync(candidate, "utf8"))) {
        fail(
          `${display(rootDir, path)}: public document links to '${target}', which is not public; ` +
            "add distribution: public to it or remove the link",
        );
      }
    }
  }
}

export interface ValidateSpecsOptions {
  readonly structureOnly?: boolean;
  /**
   * Checks the managed files and `specs/system/` against the installed `zaytra`; throws when they
   * differ. Absent in the framework monorepo, where these files are the source.
   */
  readonly checkManaged?: () => void;
  /** The monorepo builds on nothing, so its `specs/system/` stays empty. */
  readonly framework?: boolean;
}

/** `zaytra specs validate`: throws on the first error. */
export function validateSpecs(rootDir: string, options: ValidateSpecsOptions = {}): SpecsSummary {
  if (options.framework && markdownFiles(rootDir, "specs/system/**/*").length > 0) {
    fail("specs/system/ must be empty in the framework monorepo");
  }
  options.checkManaged?.();
  validateForbiddenNormativeKeywords(rootDir);
  validateWikiLinks(rootDir);
  validateDocumentLanguage(rootDir);
  validatePublicDocuments(rootDir);
  const specs = loadCanonicalSpecs(rootDir);
  validateUniqueness(rootDir, specs);
  validateComposition(rootDir, specs);
  const own = specs.filter((spec) => spec.layer === PROJECT_LAYER);
  if (!options.structureOnly) {
    for (const { path, frontmatter } of specs) {
      if (frontmatter.status !== undefined && !SPEC_STATUSES.has(frontmatter.status)) {
        fail(
          `${display(rootDir, path)}: invalid canonical specification status. Omit status or use ${[...SPEC_STATUSES].join(", ")}`,
        );
      }
    }
    validateTestLinks(rootDir, own);
  }
  validateImplementationPaths(rootDir, own);
  validateCompositionSpecs(rootDir);
  return {
    specs: own.length,
    requirements: own.reduce((sum, spec) => sum + spec.requirements.length, 0),
    scenarios: own.reduce(
      (sum, spec) =>
        sum + spec.requirements.reduce((inner, rule) => inner + rule.scenarioIds.length, 0),
      0,
    ),
    systemSpecs: specs.length - own.length,
  };
}

function qualifyHeadings(text: string, prefix: string): string {
  return prefix ? text.replace(/^(#{3,4}) ((?:BR|SC)-[a-z0-9]{4})\b/gm, `$1 ${prefix}$2`) : text;
}

/**
 * The effective view of a spec: its requirements and every requirement it includes. Requirements of
 * the system layer appear as `zaytra:BR-<short-id>` and are marked read-only.
 */
export function composeSpec(rootDir: string, requested: string, specs: readonly CanonicalSpec[]) {
  const specsByKey = new Map(specs.map((spec) => [spec.key, spec]));
  const root = specsByKey.get(requested);
  if (!root) {
    fail(`unknown canonical specification '${requested}'`);
  }
  const requirements = [...composeRequirements(root, specsByKey, rootDir).values()];
  const sources = collectCompositionSources(root, specsByKey);
  const readOnly = (spec: CanonicalSpec) => (spec.layer === SYSTEM_LAYER ? " (read-only)" : "");
  const sourceList = [...sources.values()]
    .map(
      (spec) =>
        `- ${spec.key}${readOnly(spec)}: [[${relative(rootDir, spec.path).replace(/\.md$/, "")}|${spec.frontmatter.title}]]`,
    )
    .join("\n");
  const body = requirements
    .map(
      (requirement) =>
        `<!-- source: ${requirement.owner.key}${readOnly(requirement.owner)} -->\n\n${qualifyHeadings(requirement.text, requirement.owner.layer.prefix)}`,
    )
    .join("\n\n");
  return `# Effective specification: ${root.frontmatter.title}

Root specification: ${root.key}

## Sources

${sourceList}

## Requirements

${body || "_No effective requirements._"}
`;
}

const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/** A spec ID that is not used in the project layer yet. */
export function newSpecId(rootDir: string, random: () => number = Math.random): string {
  const taken = new Set(
    markdownFiles(rootDir, `${PROJECT_LAYER.directory}/**/*.md`).flatMap((path) => {
      const id = readFrontmatter(readFileSync(path, "utf8"))?.id;
      return id === undefined ? [] : [String(id)];
    }),
  );
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const id = Array.from(
      { length: 4 },
      () => ID_ALPHABET[Math.floor(random() * ID_ALPHABET.length)],
    ).join("");
    if (!taken.has(id)) {
      return id;
    }
  }
  throw new Error("Could not generate a free spec ID");
}

/**
 * The initial composition spec of a new service or App: frontmatter only, so the unit passes
 * `zaytra specs validate` until its requirements are written.
 */
export function compositionSpecSource(
  kind: SpecUnit["kind"],
  name: string,
  id: string,
  implementation: readonly string[],
): string {
  const lines = [
    "---",
    `id: "${id}"`,
    `type: ${kind === "service" ? "service" : "library"}`,
    `title: ${kind === "service" ? `Service ${name}` : `App ${name}`}`,
    ...(kind === "service" ? [`service: ${name}`] : []),
    ...(implementation.length > 0
      ? ["implementation:", ...implementation.map((path) => `  - ${path}`)]
      : []),
    "---",
    "",
  ];
  return lines.join("\n");
}
