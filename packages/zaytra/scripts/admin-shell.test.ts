import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  externalAliases,
  rewriteExternalAliases,
  scrubBuildRoot,
  SHELL_BUILD_ROOT,
  shellRuntimePackages,
} from "./admin-shell.js";
import type { PackageManifest } from "./workspaces.js";

describe("shellRuntimePackages", () => {
  it("keeps packages that the trace does not explain by dependencies of other packages", () => {
    const traced = new Map<string, PackageManifest>([
      [
        "next",
        {
          name: "next",
          dependencies: { "styled-jsx": "5.1.6" },
          optionalDependencies: { sharp: "^0.34.4" },
          peerDependencies: { react: "^19.0.0", "@opentelemetry/api": "^1.1.0" },
          peerDependenciesMeta: { "@opentelemetry/api": { optional: true } },
        },
      ],
      ["styled-jsx", { name: "styled-jsx" }],
      ["sharp", { name: "sharp" }],
      ["react", { name: "react" }],
      ["@opentelemetry/api", { name: "@opentelemetry/api" }],
      ["require-in-the-middle", { name: "require-in-the-middle", dependencies: { debug: "^4" } }],
      ["debug", { name: "debug" }],
    ]);

    assert.deepEqual(shellRuntimePackages(traced), ["next", "react", "require-in-the-middle"]);
  });
});

describe("Turbopack externals", () => {
  it("rewrites hashed aliases and their subpaths in server chunks to the package names", () => {
    const dir = mkdtempSync(join(tmpdir(), "admin-shell-"));
    try {
      const nodeModules = join(dir, ".next", "node_modules");
      mkdirSync(join(nodeModules, "@scope"), { recursive: true });
      symlinkSync("../../node_modules/graphql", join(nodeModules, "graphql-934fd3f8ef35902b"));
      symlinkSync("../../../node_modules/@scope/pkg", join(nodeModules, "@scope", "pkg-0123abcd"));
      const aliases = externalAliases(nodeModules);
      assert.deepEqual(Object.fromEntries(aliases), {
        "@scope/pkg-0123abcd": "@scope/pkg",
        "graphql-934fd3f8ef35902b": "graphql",
      });

      const chunk = join(dir, ".next", "server", "chunks", "ssr", "chunk.js");
      mkdirSync(join(chunk, ".."), { recursive: true });
      writeFileSync(
        chunk,
        'b.exports=a.x("graphql-934fd3f8ef35902b",()=>require("graphql-934fd3f8ef35902b"));' +
          'c.exports=a.x("@scope/pkg-0123abcd",()=>require("@scope/pkg-0123abcd"));' +
          'd.exports=a.x("graphql-934fd3f8ef35902b/language",()=>require("graphql-934fd3f8ef35902b/language"));',
      );
      rewriteExternalAliases(join(dir, ".next", "server"), aliases);
      assert.equal(
        readFileSync(chunk, "utf8"),
        'b.exports=a.x("graphql",()=>require("graphql"));' +
          'c.exports=a.x("@scope/pkg",()=>require("@scope/pkg"));' +
          'd.exports=a.x("graphql/language",()=>require("graphql/language"));',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("fails when an alias stays in a chunk", () => {
    const dir = mkdtempSync(join(tmpdir(), "admin-shell-"));
    try {
      writeFileSync(join(dir, "chunk.js"), "require('graphql-934fd3f8ef35902b')");
      assert.throws(
        () => rewriteExternalAliases(dir, new Map([["graphql-934fd3f8ef35902b", "graphql"]])),
        /left unresolved/,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("scrubBuildRoot", () => {
  it("replaces the build machine path in scripts and JSON", () => {
    const dir = mkdtempSync(join(tmpdir(), "admin-shell-"));
    try {
      const root = "/Users/someone/Projects/zaytra";
      writeFileSync(join(dir, "server.js"), `const c={"outputFileTracingRoot":"${root}"}`);
      writeFileSync(join(dir, "files.json"), JSON.stringify({ appDir: `${root}/admin` }));
      writeFileSync(join(dir, "notes.txt"), root);
      scrubBuildRoot(dir, root);
      assert.equal(
        readFileSync(join(dir, "server.js"), "utf8"),
        `const c={"outputFileTracingRoot":"${SHELL_BUILD_ROOT}"}`,
      );
      assert.deepEqual(JSON.parse(readFileSync(join(dir, "files.json"), "utf8")), {
        appDir: `${SHELL_BUILD_ROOT}/admin`,
      });
      assert.equal(readFileSync(join(dir, "notes.txt"), "utf8"), root);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
