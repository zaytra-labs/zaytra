import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { shellRuntimePackages } from "./admin-shell.js";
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
