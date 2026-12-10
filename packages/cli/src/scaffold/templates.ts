import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * `zaytra create` and `zaytra add` templates live in `templates/` of the `@zaytra/cli` package: next to
 * `src/` in the monorepo and next to `dist/` in the installed package.
 *
 * A file with the `.tmpl` suffix is a template: the suffix is removed, `{{key}}` in the content is replaced
 * with the variable value. Other files are copied byte for byte. The `__name__` path segment
 * is replaced with the unit name; `_gitignore`, `_dockerignore`, `_env.example`, `_githooks` and
 * `_github` get a leading dot, because `npm pack` does not include `.gitignore` in the tarball and
 * dot directories are easy to lose. The executable bit of a file is kept (`.githooks/pre-commit`).
 */
export const TEMPLATE_SUFFIX = ".tmpl";

const DOTFILES: Record<string, string> = {
  _gitignore: ".gitignore",
  _dockerignore: ".dockerignore",
  "_env.example": ".env.example",
  _githooks: ".githooks",
  _github: ".github",
};

export type TemplateVariables = Readonly<Record<string, string>>;

let templatesRoot: string | undefined;

export function templatesDir(): string {
  if (templatesRoot) {
    return templatesRoot;
  }
  let directory = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(join(directory, "templates", "project"))) {
    const parent = dirname(directory);
    if (parent === directory) {
      throw new Error("Templates of @zaytra/cli are not found next to the CLI");
    }
    directory = parent;
  }
  templatesRoot = join(directory, "templates");
  return templatesRoot;
}

export function templatePath(...segments: string[]): string {
  return join(templatesDir(), ...segments);
}

function listFiles(directory: string): string[] {
  return readdirSync(directory)
    .sort()
    .flatMap((entry) => {
      const path = join(directory, entry);
      return statSync(path).isDirectory() ? listFiles(path) : [path];
    });
}

function targetName(segment: string, variables: TemplateVariables): string {
  const name = DOTFILES[segment] ?? segment;
  return name.replaceAll("__name__", variables.name ?? "__name__");
}

export function renderText(source: string, variables: TemplateVariables): string {
  return source.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
    const value = variables[key];
    if (value === undefined) {
      throw new Error(`Template variable "${key}" is not defined`);
    }
    return value;
  });
}

export interface RenderOptions {
  /** Overwrite existing files; without it an existing file is an error. */
  readonly overwrite?: boolean;
}

/**
 * Copies the `source` template into `target` and returns the paths of the written files relative to `target`.
 * Existing files are checked before writing, so a failure does not leave a half-written unit.
 */
export function renderTemplate(
  source: string,
  target: string,
  variables: TemplateVariables,
  options: RenderOptions = {},
): string[] {
  const files = listFiles(source).map((file) => {
    const segments = relative(source, file).split(/[\\/]/);
    const last = segments.length - 1;
    const isTemplate = segments[last]!.endsWith(TEMPLATE_SUFFIX);
    if (isTemplate) {
      segments[last] = segments[last]!.slice(0, -TEMPLATE_SUFFIX.length);
    }
    const output = join(target, ...segments.map((segment) => targetName(segment, variables)));
    return { file, output, isTemplate };
  });
  if (!options.overwrite) {
    const existing = files.filter(({ output }) => existsSync(output));
    if (existing.length > 0) {
      throw new Error(
        `Files already exist: ${existing.map(({ output }) => relative(target, output)).join(", ")}`,
      );
    }
  }
  for (const { file, output, isTemplate } of files) {
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(
      output,
      isTemplate ? renderText(readFileSync(file, "utf8"), variables) : readFileSync(file),
    );
    if (statSync(file).mode & 0o111) {
      chmodSync(output, 0o755);
    }
  }
  return files.map(({ output }) => relative(target, output));
}
