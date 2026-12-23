import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  ADMIN_SHARED_MODULES,
  ADMIN_SHARED_VERSIONS,
  sharedPackageName,
} from "@zaytra/admin-contract";
import { adminSdkExternals } from "./admin-sdk.js";

test("zaytra/admin keeps shared singletons and their subpaths external", () => {
  const externals = adminSdkExternals();
  for (const name of ["react", "react/*", "react-intl", "@apollo/client", "@apollo/client/*"]) {
    assert.ok(externals.includes(name), name);
  }
  assert.ok(!externals.some((name) => name.startsWith("zaytra")));
  // The UI kit (shadcn/ui on Radix) is bundled into the SDK rather than shared.
  for (const name of ["antd", "radix-ui"]) {
    assert.ok(!externals.includes(name), name);
  }
});

test("shared packages of zaytra/admin are optional peers with the versions of the shell", () => {
  const manifest = JSON.parse(
    readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../package.json"), "utf8"),
  ) as {
    dependencies: Record<string, string>;
    peerDependencies: Record<string, string>;
    peerDependenciesMeta: Record<string, { optional?: boolean }>;
  };
  // `zaytra/admin` types reference these packages; a project with admin modules installs them itself.
  for (const module of ADMIN_SHARED_MODULES) {
    const name = sharedPackageName(module);
    if (name === "zaytra" || manifest.dependencies[name]) {
      continue;
    }
    assert.equal(manifest.peerDependencies[name], `^${ADMIN_SHARED_VERSIONS[module]}`, name);
    assert.equal(manifest.peerDependenciesMeta[name]?.optional, true, name);
  }
});
