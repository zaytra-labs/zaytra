import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const sdkRoot = __dirname;

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return sources(path);
    }
    return /\.tsx?$/.test(entry.name) && !entry.name.endsWith(".test.ts") ? [path] : [];
  });
}

// D17: `zaytra/admin` is built separately from the shell and does not pull in Next.js or internal shell modules.
describe("zaytra/admin boundary", () => {
  it.each(sources(sdkRoot).map((path) => [relative(sdkRoot, path), path]))(
    "%s imports only public packages and the SDK itself",
    (_name, path) => {
      const imports = [...readFileSync(path, "utf8").matchAll(/from\s+"([^"]+)"/g)].map(
        ([, specifier]) => specifier,
      );
      for (const specifier of imports) {
        expect(specifier).not.toMatch(/^(next(\/|$)|@\/|zaytra\/admin$)/);
      }
    },
  );
});
