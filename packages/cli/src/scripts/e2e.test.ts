import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { it } from "node:test";
import { validateSpecs } from "../specs/canonical.js";
import { runE2eTests } from "./e2e.js";

it("SC-pj7j, SC-sx2r: Playwright and verification agree on files and skipped groups", async () => {
  const root = mkdtempSync(join(tmpdir(), "zaytra-e2e-"));
  function write(path: string, text: string) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }

  const configFile = process.env.CONFIG_FILE;
  delete process.env.CONFIG_FILE;
  try {
    const require = createRequire(import.meta.url);
    mkdirSync(join(root, "node_modules/@playwright"), { recursive: true });
    symlinkSync(
      dirname(require.resolve("@playwright/test/package.json")),
      join(root, "node_modules/@playwright/test"),
      "junction",
    );
    write("package.json", "{}");
    write("zaytra.yml", "gateway:\n  admin:\n    port: 4001\n");
    const path = "specs/canonical/shared/billing.md";
    const content = [
      "---",
      "id: bill",
      "type: shared",
      "title: Billing",
      "status: verified",
      "---",
      "## Requirements",
      "### BR-bi01 — Gateway",
      "The client must use the configured gateway.",
      "#### SC-bi01 — Gateway address",
      "The client sees the configured address.",
      "",
    ].join("\n");
    write(path, content);
    for (const ignored of ["e2e/archive/old.spec.ts", "e2e/dist/built.spec.ts", "e2e/old.e2e.ts"]) {
      write(ignored, 'throw new Error("unexpected discovery");');
    }
    write(
      "e2e/.hidden/gateway.spec.ts",
      [
        'import { test, expect } from "@playwright/test";',
        'test.describe("disabled", () => {',
        '  test("SC-bi02", async () => { throw Error("should be skipped"); });',
        '  test.skip(true, "disabled");',
        '  test.describe(() => { test("SC-bi03", async () => { throw Error("should be skipped"); }); });',
        "});",
        'test("SC-bi04", { annotation: { type: "skip" } } as const, async () => { throw Error("should be skipped"); });',
        'test.describe("active", () => {',
        '  test("SC-bi01: configured gateway", async ({ baseURL }) => {',
        '    expect(baseURL).toBe(process.env.ZAYTRA_E2E_BASE_URL || "http://localhost:4001");',
        "  });",
        "});",
      ].join("\n"),
    );
    await runE2eTests(
      [],
      { reporter: "line", workers: 1 },
      {
        root,
        framework: false,
        buildDir: join(root, ".zaytra/build"),
        projectManifest: "",
        platformManifest: "",
      },
    );
    assert.equal(validateSpecs(root).scenarios, 1);
    assert.equal(readFileSync(join(root, path), "utf8"), content);
    for (const id of ["SC-bi02", "SC-bi03", "SC-bi04"]) {
      write(path, content.replace("SC-bi01", id));
      assert.throws(
        () => validateSpecs(root),
        new RegExp(`verified scenario ${id} has no test link`),
      );
    }
  } finally {
    if (configFile !== undefined) {
      process.env.CONFIG_FILE = configFile;
    }
    rmSync(root, { recursive: true, force: true });
  }
});
