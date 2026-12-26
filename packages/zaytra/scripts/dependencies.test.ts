import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { collectDependencies, mergeShellDependencies, withCliDependency } from "./dependencies.js";

let rootDir: string;

function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value));
}

/** A workspace with a single source file; returns the file path as the importing module. */
function workspace(name: string, dependencies: Record<string, string>): string {
  const dir = join(rootDir, "packages", name);
  writeJson(join(dir, "package.json"), { name: `@zaytra/${name}`, dependencies });
  const source = join(dir, "src", "index.ts");
  mkdirSync(dirname(source), { recursive: true });
  writeFileSync(source, "");
  return source;
}

function install(dir: string, name: string, version: string): void {
  writeJson(join(dir, "node_modules", name, "package.json"), { name, version });
}

beforeEach(() => {
  rootDir = mkdtempSync(join(tmpdir(), "zaytra-dependencies-"));
  writeJson(join(rootDir, "package.json"), { name: "root", resolutions: { pinned: "1.4.0" } });
  writeJson(join(rootDir, "packages/dbos/otel/package.json"), {
    name: "@dbos-inc/otel",
  });
  mkdirSync(join(rootDir, "packages"), { recursive: true });
});

afterEach(() => rmSync(rootDir, { recursive: true, force: true }));

describe("collectDependencies", () => {
  it("pins the gateway plugins to the versions tested with the platform", () => {
    const gateway = "@graphql-hive/gateway";
    const importer = workspace("gateway", { [gateway]: "3.0.1" });
    const expected = {
      [gateway]: "3.0.1",
      "@graphql-hive/plugin-aws-sigv4": "3.0.0",
      "@graphql-hive/plugin-opentelemetry": "2.0.1",
      "@graphql-mesh/plugin-prometheus": "3.0.1",
    };
    for (const [name, version] of Object.entries(expected)) install(rootDir, name, version);
    const result = collectDependencies(rootDir, [{ specifier: gateway, importer }]);
    assert.deepEqual(result.dependencies, expected);
  });

  it("takes the ranges of the importing workspaces, resolutions and the peer range", () => {
    const importer = workspace("a", { lib: "^1.0.0", pinned: "^1.0.0", graphql: "^16.9.0" });
    install(rootDir, "lib", "1.2.0");
    install(rootDir, "pinned", "1.4.0");
    install(rootDir, "graphql", "16.11.0");

    const result = collectDependencies(rootDir, [
      { specifier: "lib/sub", importer },
      { specifier: "pinned", importer },
      { specifier: "graphql", importer },
      { specifier: "node:fs", importer },
    ]);

    assert.deepEqual(result.dependencies, { lib: "^1.0.0", pinned: "1.4.0" });
    assert.deepEqual(result.peerDependencies, { graphql: "^16.9.0" });
  });

  it("fails if workspaces load different versions of a package", () => {
    const first = workspace("a", { lib: "^1.0.0" });
    const second = workspace("b", { lib: "^2.0.0" });
    install(rootDir, "lib", "1.2.0");
    install(join(rootDir, "packages", "b"), "lib", "2.0.0");

    assert.throws(
      () =>
        collectDependencies(rootDir, [
          { specifier: "lib", importer: first },
          { specifier: "lib", importer: second },
        ]),
      /lib resolves to different versions: 1\.2\.0 \(packages\/a\); 2\.0\.0 \(packages\/b\)/,
    );
  });

  it("fails on an import not declared in the importing workspace", () => {
    const importer = workspace("a", {});
    install(rootDir, "lib", "1.2.0");

    assert.throws(
      () => collectDependencies(rootDir, [{ specifier: "lib", importer }]),
      /lib is imported by packages\/a but not declared/,
    );
  });
});

describe("mergeShellDependencies", () => {
  const backend = { dependencies: { shared: "^1.0.0" }, peerDependencies: { graphql: "^16.9.0" } };

  function admin(dependencies: Record<string, string>): string {
    const dir = join(rootDir, "admin");
    writeJson(join(dir, "package.json"), { name: "admin-next-shell", dependencies });
    return dir;
  }

  it("adds shell packages and checks shared ones against the backend range", () => {
    const dir = admin({ next: "16.0.6", shared: "^1.2.0", graphql: "^16.9.0" });
    install(dir, "next", "16.0.6");
    install(dir, "shared", "1.3.0");
    install(dir, "graphql", "16.14.2");

    const result = mergeShellDependencies(dir, backend, ["graphql", "next", "shared"]);

    assert.deepEqual(result.dependencies, { next: "16.0.6", shared: "^1.0.0" });
    assert.deepEqual(result.peerDependencies, { graphql: "^16.9.0" });
  });

  it("fails on a shell package outside the backend range or not declared in admin", () => {
    const dir = admin({ shared: "^2.0.0" });
    install(dir, "shared", "2.0.0");
    install(dir, "react", "19.2.0");

    assert.throws(
      () => mergeShellDependencies(dir, backend, ["react", "shared"]),
      (error: Error) =>
        /react is loaded by the admin shell but not declared/.test(error.message) &&
        /shared@2\.0\.0 of the admin shell does not satisfy zaytra range \^1\.0\.0/.test(
          error.message,
        ),
    );
  });
});

describe("withCliDependency", () => {
  it("adds @zaytra/cli at the package version in sorted order", () => {
    const result = withCliDependency(
      {
        dependencies: { "@apollo/server": "^4.11.0", pg: "8.22.0" },
        peerDependencies: { zod: "^3.24.0" },
      },
      "0.2.0-beta.0",
    );
    assert.deepEqual(Object.entries(result.dependencies), [
      ["@apollo/server", "^4.11.0"],
      ["@zaytra/cli", "0.2.0-beta.0"],
      ["pg", "8.22.0"],
    ]);
    assert.deepEqual(result.peerDependencies, { zod: "^3.24.0" });
  });
});
