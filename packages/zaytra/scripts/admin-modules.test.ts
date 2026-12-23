import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  cacheControlFor,
  isAdminModulePath,
  resolveAdminModuleFile,
} from "../src/bin/admin-modules.js";

const modulesDir = realpathSync(mkdtempSync(join(tmpdir(), "zaytra-admin-modules-")));
mkdirSync(join(modulesDir, "billing", "static"), { recursive: true });
writeFileSync(join(modulesDir, "billing", "mf-manifest.json"), "{}");
writeFileSync(join(modulesDir, "billing", "static", "page.0123abcd.js"), "");
writeFileSync(join(modulesDir, "extensions.json"), "{}");

test("serves files of built modules only", () => {
  assert.ok(isAdminModulePath("/_zaytra/admin/modules/billing/mf-manifest.json"));
  assert.ok(!isAdminModulePath("/_zaytra/admin/modules"));
  assert.equal(
    resolveAdminModuleFile(modulesDir, "/_zaytra/admin/modules/billing/static/page.0123abcd.js"),
    join(modulesDir, "billing", "static", "page.0123abcd.js"),
  );
  for (const path of [
    "/_zaytra/admin/modules/extensions.json",
    "/_zaytra/admin/modules/billing/missing.js",
    "/_zaytra/admin/modules/billing/static",
    "/_zaytra/admin/modules/billing/../../../etc/passwd",
    "/_zaytra/admin/modules/billing/%2e%2e/%2e%2e/etc/passwd",
    "/_zaytra/admin/modules/billing/%E0%A4%A",
    "/_zaytra/admin/modules/billing%2F..%2Fextensions.json",
    "/_zaytra/admin/modules/billing/%2E%2E/extensions.json",
    "/_zaytra/admin/modules/billing//mf-manifest.json",
    "/_zaytra/admin/modules/billing/..%5Cextensions.json",
  ]) {
    assert.equal(resolveAdminModuleFile(modulesDir, path), undefined, path);
  }
});

test("revalidates manifests and caches hashed assets", () => {
  assert.equal(cacheControlFor(join(modulesDir, "billing", "mf-manifest.json")), "no-cache");
  assert.match(
    cacheControlFor(join(modulesDir, "billing", "static", "page.0123abcd.js")),
    /immutable/,
  );
});
