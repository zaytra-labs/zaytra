import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const CLI_PACKAGE = "@zaytra/cli";
export const CLI_BIN = "zaytra";

interface CliManifest {
  readonly bin?: string | Record<string, string>;
}

function resolveFrom(base: string): string | undefined {
  try {
    return createRequire(base).resolve(`${CLI_PACKAGE}/package.json`);
  } catch {
    return undefined;
  }
}

/**
 * The `zaytra` bin of `@zaytra/cli`: first the one the project in `cwd` resolves, then the dependency
 * of the `zaytra` package that `fromUrl` belongs to.
 */
export function resolveCliEntry(cwd: string, fromUrl: string | URL): URL {
  const manifestPath =
    resolveFrom(join(resolve(cwd), "package.json")) ?? resolveFrom(fromUrl.toString());
  if (!manifestPath) {
    throw new Error(
      `${CLI_PACKAGE} is not installed next to zaytra; reinstall zaytra or add ${CLI_PACKAGE} to the project`,
    );
  }
  const { bin } = JSON.parse(readFileSync(manifestPath, "utf8")) as CliManifest;
  const relative = typeof bin === "string" ? bin : bin?.[CLI_BIN];
  if (!relative) {
    throw new Error(`${CLI_PACKAGE} at ${dirname(manifestPath)} has no "${CLI_BIN}" bin`);
  }
  return pathToFileURL(join(dirname(manifestPath), relative));
}
