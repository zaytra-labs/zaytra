import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { getAdminShellConfig } from "./admin-shell.js";

let projectDir: string;
const savedEnv = { ...process.env };

beforeEach(() => {
  projectDir = mkdtempSync(join(tmpdir(), "zaytra-admin-shell-"));
  writeFileSync(join(projectDir, "package.json"), "{}");
  process.env.CONFIG_FILE = join(projectDir, "zaytra.yml");
});

afterEach(() => {
  process.env = { ...savedEnv };
  rmSync(projectDir, { recursive: true, force: true });
});

describe("getAdminShellConfig", () => {
  // Module cache: there is a single configuration file in the test process.
  it("validates only global.environment, admin and observability", () => {
    writeFileSync(
      join(projectDir, "zaytra.yml"),
      [
        "global:",
        "  environment: production",
        "observability:",
        "  enabled: false",
        "admin:",
        "  enabled: true",
        "  graphql:",
        "    upstream_url: http://127.0.0.1:4001/graphql",
        "  branding:",
        "    product_name: Acme",
        // Sections the shell does not read: service env is not set in the admin container.
        "database:",
        "  port: ${PGPORT}",
        "services:",
        "  apps:",
        "    public_http:",
        "      public_base_url: ${APPS_PUBLIC_BASE_URL_NOT_SET}",
        "",
      ].join("\n"),
    );
    const config = getAdminShellConfig();
    assert.equal(config.global.environment, "production");
    assert.equal(config.admin?.branding.product_name, "Acme");
    assert.deepEqual(config.devAssetOrigins, []);

    process.env.ZAYTRA_ADMIN_DEV = "1";
    mkdirSync(join(projectDir, ".zaytra/build/admin"), { recursive: true });
    writeFileSync(
      join(projectDir, ".zaytra/build/admin/extensions.dev.json"),
      JSON.stringify({
        version: 1,
        extensions: [{ remote: { manifestUrl: "http://localhost:3201/billing/mf-manifest.json" } }],
      }),
    );
    assert.deepEqual(getAdminShellConfig().devAssetOrigins, ["http://localhost:3201"]);
  });
});
