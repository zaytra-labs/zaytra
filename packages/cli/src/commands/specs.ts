import chalk from "chalk";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { globSync } from "glob";
import { parse as parseYaml } from "yaml";
import { getProject } from "../project.js";

type SpecStatus = "draft" | "accepted" | "retired";

interface Frontmatter {
  id: string;
  type: string;
  title: string;
  status: SpecStatus;
  includes?: SpecInclude[];
}
interface SpecInclude {
  spec: string;
  ref: string;
}

interface MarkdownDocument {
  path: string;
  content: string;
  frontmatter: Frontmatter;
}

interface RequirementBlock {
  id: string;
  text: string;
  scenarioIds: string[];
}

interface CanonicalSpec extends MarkdownDocument {
  requirements: RequirementBlock[];
}

interface SpecsComposeOptions {
  output?: string;
}

interface ComposedRequirement extends RequirementBlock {
  owner: CanonicalSpec;
}

const REQUIREMENT_ID = /^BR-[a-z0-9]{4}$/;
const SCENARIO_ID = /^SC-[a-z0-9]{4}$/;
const SHORT_ID = /^[a-z0-9]{4}$/;
const SPEC_STATUSES: ReadonlySet<SpecStatus> = new Set(["draft", "accepted", "retired"]);
const FORBIDDEN_RFC_KEYWORD = /\b(?:MUST|SHALL|SHOULD|MAY|REQUIRED|RECOMMENDED|OPTIONAL)\b/;
const NON_LATIN_LETTER = /[^\P{L}\p{Script=Latin}]/u;

function fail(message: string): never {
  throw new Error(message);
}

function parseMarkdown(path: string): MarkdownDocument {
  const content = readFileSync(path, "utf8");
  const match = content.match(/^---\n([\s\S]*?)\n---\n/);
  if (!match) {
    fail(`${path}: missing YAML frontmatter`);
  }

  const frontmatter = parseYaml(match[1]) as Frontmatter;
  if (!frontmatter || typeof frontmatter !== "object") {
    fail(`${path}: invalid YAML frontmatter`);
  }
  for (const field of ["id", "type", "title", "status"] as const) {
    if (!frontmatter[field]) {
      fail(`${path}: missing frontmatter field '${field}'`);
    }
  }

  return { path, content, frontmatter };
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
    const start = heading.index! + heading[0].length;
    const end = headings[index + 1]?.index ?? text.length;
    const body = text.slice(start, end);
    if (/^-\s+(?:\*\*)?(?:GIVEN|WHEN|THEN|AND|BUT)(?:\*\*)?(?:\s|$)/im.test(body)) {
      fail(`${source}: ${scenarioId} must use prose instead of Gherkin steps`);
    }

    const description = body.split(/^\s*(?:Evidence:|Evidence status:)/m, 1)[0].trim();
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
    if (!/^(?:BR|SC)-[a-z0-9]{4}$/.test(heading[1])) {
      fail(`${source}: invalid ID '${heading[1]}', expected four characters [a-z0-9]`);
    }
  }

  const headings = [...body.matchAll(/^### (BR-[a-z0-9]{4})\b.*$/gm)];
  if (headings.length === 0) {
    fail(`${source}: requirements section has no BR-* headings`);
  }

  const prefix = body.slice(0, headings[0].index).trim();
  if (prefix) {
    fail(`${source}: content before the first requirement is not allowed`);
  }

  return headings.map((heading, index) => {
    const id = heading[1];
    if (!REQUIREMENT_ID.test(id)) {
      fail(`${source}: invalid requirement ID '${id}'`);
    }
    const start = heading.index!;
    const end = headings[index + 1]?.index ?? body.length;
    const text = body.slice(start, end).trim();
    const scenarioIds = [...text.matchAll(/^#### (SC-[a-z0-9]{4})\b.*$/gm)].map(
      (scenario) => scenario[1],
    );
    if (scenarioIds.length === 0) {
      fail(`${source}: ${id} must contain at least one scenario`);
    }
    for (const scenarioId of scenarioIds) {
      if (!SCENARIO_ID.test(scenarioId)) {
        fail(`${source}: invalid scenario ID '${scenarioId}'`);
      }
    }
    validateScenarioSyntax(text, source);
    return { id, text, scenarioIds };
  });
}

function parseCanonicalSpec(path: string): CanonicalSpec {
  const document = parseMarkdown(path);
  if (!SHORT_ID.test(document.frontmatter.id)) {
    fail(`${path}: invalid canonical specification ID`);
  }
  if (!SPEC_STATUSES.has(document.frontmatter.status as SpecStatus)) {
    fail(`${path}: invalid canonical specification status`);
  }
  const body = sectionBody(document.content, "Requirements");
  const requirements = body === undefined ? [] : parseRequirements(body, path);
  return { ...document, requirements };
}

function canonicalPaths(rootDir: string): string[] {
  return globSync("specs/canonical/**/*.md", {
    cwd: rootDir,
    absolute: true,
    nodir: true,
  }).sort();
}

function testSources(rootDir: string): string {
  return globSync("{services,packages,infra,e2e,admin}/**/*.{spec,test}.{ts,tsx}", {
    cwd: rootDir,
    absolute: true,
    nodir: true,
    ignore: ["**/node_modules/**", "**/dist/**", "e2e/archive/**"],
  })
    .map((path) => readFileSync(path, "utf8"))
    .join("\n");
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

function wikiLinkTarget(link: string, source: string): string {
  const match = link.match(/^\[\[([^\]]+)\]\]$/);
  if (!match) {
    fail(`${source}: invalid wiki link '${link}'`);
  }
  return match[1].split("|", 1)[0].split("#", 1)[0];
}

function validateWikiLinks(rootDir: string): void {
  const paths = globSync("specs/**/*.md", {
    cwd: rootDir,
    absolute: true,
    nodir: true,
    ignore: ["specs/AGENTS.md", "specs/docs/**"],
  });
  for (const path of paths) {
    const content = readFileSync(path, "utf8");
    for (const match of content.matchAll(/\[\[([^\]]+)\]\]/g)) {
      const target = match[1].split("|", 1)[0].split("#", 1)[0];
      if (!target) {
        continue;
      }
      const candidate = resolve(
        rootDir,
        target.endsWith(".md") || target.endsWith(".json") ? target : `${target}.md`,
      );
      if (!candidate.startsWith(`${rootDir}/`) || !existsSync(candidate)) {
        fail(`${relative(rootDir, path)}: broken wiki link '${target}'`);
      }
    }
  }
}

function validateForbiddenNormativeKeywords(rootDir: string): void {
  const paths = globSync("specs/canonical/**/*.md", {
    cwd: rootDir,
    absolute: true,
    nodir: true,
  }).sort();

  for (const path of paths) {
    const content = readFileSync(path, "utf8");
    const match = FORBIDDEN_RFC_KEYWORD.exec(markdownProse(content));
    if (!match) {
      continue;
    }

    fail(
      `${relative(rootDir, path)}: uppercase keyword '${match[0]}' is not allowed; ` +
        "use lowercase 'must' or 'must not'",
    );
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

function validateDocumentLanguage(rootDir: string): void {
  const paths = globSync("specs/**/*.md", {
    cwd: rootDir,
    absolute: true,
    nodir: true,
  }).sort();

  for (const path of paths) {
    const source = relative(rootDir, path);
    const content = readFileSync(path, "utf8");
    const match = NON_LATIN_LETTER.exec(content);
    if (match) {
      const line = content.slice(0, match.index).split("\n").length;
      fail(`${source}:${line}: non-English letter '${match[0]}'; specs must be written in English`);
    }
  }
}

function composeRequirements(
  spec: CanonicalSpec,
  specsById: Map<string, CanonicalSpec>,
  stack: string[] = [],
  result = new Map<string, ComposedRequirement>(),
): Map<string, ComposedRequirement> {
  if (stack.includes(spec.frontmatter.id)) {
    fail(`composition cycle: ${[...stack, spec.frontmatter.id].join(" -> ")}`);
  }
  const nextStack = [...stack, spec.frontmatter.id];
  for (const include of spec.frontmatter.includes ?? []) {
    const included = specsById.get(include.spec);
    if (!included) {
      fail(`${spec.path}: included spec ${include.spec} does not exist`);
    }
    composeRequirements(included, specsById, nextStack, result);
  }
  for (const requirement of spec.requirements) {
    const previous = result.get(requirement.id);
    if (previous && previous.owner.frontmatter.id !== spec.frontmatter.id) {
      fail(
        `${spec.path}: composed requirement ${requirement.id} conflicts with ${previous.owner.path}`,
      );
    }
    result.set(requirement.id, { ...requirement, owner: spec });
  }
  return result;
}

function collectCompositionSources(
  spec: CanonicalSpec,
  specsById: Map<string, CanonicalSpec>,
  result = new Map<string, CanonicalSpec>(),
): Map<string, CanonicalSpec> {
  if (result.has(spec.frontmatter.id)) {
    return result;
  }
  result.set(spec.frontmatter.id, spec);
  for (const include of spec.frontmatter.includes ?? []) {
    collectCompositionSources(specsById.get(include.spec)!, specsById, result);
  }
  return result;
}

function validateComposition(rootDir: string, specs: CanonicalSpec[]): void {
  const specsById = new Map(specs.map((spec) => [spec.frontmatter.id, spec]));
  for (const spec of specs) {
    if (spec.frontmatter.includes !== undefined && !Array.isArray(spec.frontmatter.includes)) {
      fail(`${spec.path}: includes must be an array`);
    }
    for (const include of spec.frontmatter.includes ?? []) {
      if (!include?.spec || !include.ref) {
        fail(`${spec.path}: invalid include entry`);
      }
      const included = specsById.get(include.spec);
      if (!included) {
        fail(`${spec.path}: included spec ${include.spec} does not exist`);
      }
      const target = wikiLinkTarget(include.ref, spec.path);
      const candidate = resolve(
        rootDir,
        target.endsWith(".md") || target.endsWith(".json") ? target : `${target}.md`,
      );
      if (resolve(included.path) !== candidate) {
        fail(`${spec.path}: include ${include.spec} ref points to a different spec`);
      }
      if (spec.frontmatter.status === "accepted" && included.frontmatter.status !== "accepted") {
        fail(`${spec.path}: accepted spec includes non-accepted ${include.spec}`);
      }
    }
    composeRequirements(spec, specsById);
  }
}

function validateCanonical(rootDir: string): CanonicalSpec[] {
  validateForbiddenNormativeKeywords(rootDir);
  validateWikiLinks(rootDir);
  validateDocumentLanguage(rootDir);
  const specs = canonicalPaths(rootDir).map(parseCanonicalSpec);
  assertUnique(
    specs.map((spec) => [spec.frontmatter.id, spec.path] as [string, string]),
    "specification ID",
  );
  assertUnique(
    specs.flatMap((spec) =>
      spec.requirements.map((rule) => [rule.id, spec.path] as [string, string]),
    ),
    "requirement ID",
  );
  assertUnique(
    specs.flatMap((spec) =>
      spec.requirements.flatMap((rule) =>
        rule.scenarioIds.map((scenarioId) => [scenarioId, spec.path] as [string, string]),
      ),
    ),
    "scenario ID",
  );
  validateComposition(rootDir, specs);

  const sources = testSources(rootDir);
  for (const spec of specs.filter((entry) => entry.frontmatter.status === "accepted")) {
    for (const requirement of spec.requirements) {
      for (const scenarioId of requirement.scenarioIds) {
        if (!sources.includes(scenarioId)) {
          fail(`${relative(rootDir, spec.path)}: accepted scenario ${scenarioId} has no test link`);
        }
      }
    }
  }
  return specs;
}

function renderComposition(rootDir: string, root: CanonicalSpec, specs: CanonicalSpec[]): string {
  const specsById = new Map(specs.map((spec) => [spec.frontmatter.id, spec]));
  const requirements = [...composeRequirements(root, specsById).values()];
  const sources = collectCompositionSources(root, specsById);

  const sourceList = [...sources.values()]
    .map(
      (spec) =>
        `- ${spec.frontmatter.id}: [[${relative(rootDir, spec.path).replace(/\.md$/, "")}|${spec.frontmatter.title}]]`,
    )
    .join("\n");
  const body = requirements
    .map(
      (requirement) =>
        `<!-- source: ${requirement.owner.frontmatter.id} -->\n\n${requirement.text}`,
    )
    .join("\n\n");

  return `# Effective specification: ${root.frontmatter.title}

Root specification: ${root.frontmatter.id}

## Sources

${sourceList}

## Requirements

${body || "_No effective requirements._"}
`;
}

export async function specsComposeCommand(
  requested: string,
  options: SpecsComposeOptions,
): Promise<void> {
  const rootDir = getProject().root;
  try {
    const canonical = validateCanonical(rootDir);
    const root = canonical.find((spec) => spec.frontmatter.id === requested);
    if (!root) {
      fail(`unknown canonical specification '${requested}'`);
    }
    const output = renderComposition(rootDir, root, canonical);
    if (!options.output) {
      process.stdout.write(output);
      return;
    }

    const outputPath = resolve(rootDir, options.output);
    if (existsSync(outputPath)) {
      fail(`output already exists: ${outputPath}`);
    }
    mkdirSync(dirname(outputPath), { recursive: true });
    writeFileSync(outputPath, output, "utf8");
    console.log(chalk.green(`\n✅ Composed: ${requested}`));
    console.log(chalk.gray(`   Written to ${relative(rootDir, outputPath)}\n`));
  } catch (error) {
    console.error(chalk.red(`\n❌ ${(error as Error).message}\n`));
    process.exitCode = 1;
  }
}

export async function specsValidateCommand(): Promise<void> {
  const rootDir = getProject().root;
  try {
    const canonical = validateCanonical(rootDir);
    const requirementCount = canonical.reduce((sum, spec) => sum + spec.requirements.length, 0);
    const scenarioCount = canonical.reduce(
      (sum, spec) =>
        sum +
        spec.requirements.reduce((inner, requirement) => inner + requirement.scenarioIds.length, 0),
      0,
    );
    console.log(chalk.green("\n✅ Specifications are valid"));
    console.log(
      chalk.gray(
        `   Canonical: ${canonical.length}, requirements: ${requirementCount}, scenarios: ${scenarioCount}\n`,
      ),
    );
  } catch (error) {
    console.error(chalk.red(`\n❌ ${(error as Error).message}\n`));
    process.exitCode = 1;
  }
}
