import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { collectPlaceholders, parseConfigYaml } from "@zaytra/service-config";
import { parse } from "yaml";
import { activateGitHooks } from "../commands/setup.js";
import { createProject } from "./create.js";
import { addDependencies, versionOf } from "./dependencies.js";
import { renderDotenv } from "./env.js";
import { assertUnitName, unitVariables } from "./naming.js";
import { registerApp, registerService } from "./project-config.js";
import { renderTemplate } from "./templates.js";
import { scaffoldAdmin, scaffoldApp, scaffoldService, type TakenNames } from "./units.js";

const directories: string[] = [];

function temporary(prefix: string): string {
  const directory = mkdtempSync(join(tmpdir(), prefix));
  directories.push(directory);
  return directory;
}

after(() => {
  for (const directory of directories) {
    rmSync(directory, { recursive: true, force: true });
  }
});

const PLATFORM: TakenNames = {
  services: new Set(["iam", "project", "apps"]),
  apps: new Set(["zaytra-smtp"]),
};

async function minimalProject(): Promise<string> {
  const root = join(temporary("zaytra-create-"), "demo");
  await createProject(root, { template: "minimal", install: false, packageManager: "npm" });
  return root;
}

function readConfig(root: string) {
  return parseConfigYaml(readFileSync(join(root, "zaytra.yml"), "utf8")) as {
    global: { runtime: string };
    runtimes: Record<string, { services: string[] }>;
    services: Record<string, { ports?: { admin_graphql?: number }; db?: { database?: string } }> & {
      apps: { applications: Record<string, { enabled: boolean }> };
    };
  };
}

describe("names", () => {
  it("accepts kebab-case and derives template forms", () => {
    assertUnitName("service", "crm-sync");
    assert.deepEqual(unitVariables("crm-sync"), {
      name: "crm-sync",
      Name: "CrmSync",
      nameCamel: "crmSync",
      name_: "crm_sync",
      title: "Crm Sync",
    });
  });

  it("rejects names that cannot be a directory, service and URL segment at once", () => {
    for (const name of ["Billing", "crm_sync", "1st", "crm-", "-crm", "crm--sync"]) {
      assert.throws(() => assertUnitName("service", name), /kebab-case/);
    }
  });
});

describe("templates", () => {
  it("substitutes variables, renames dotfiles and the __name__ segment", () => {
    const source = temporary("zaytra-template-");
    mkdirSync(join(source, "src"));
    writeFileSync(join(source, "src", "__name__.ts.tmpl"), "export const {{nameCamel}} = 1;\n");
    writeFileSync(join(source, "_gitignore"), "node_modules/\n");
    const target = join(temporary("zaytra-render-"), "out");
    const files = renderTemplate(source, target, unitVariables("crm-sync"));
    assert.deepEqual(files.sort(), [".gitignore", join("src", "crm-sync.ts")]);
    assert.equal(
      readFileSync(join(target, "src", "crm-sync.ts"), "utf8"),
      "export const crmSync = 1;\n",
    );
  });

  it("refuses to overwrite and writes nothing when one file exists", () => {
    const source = temporary("zaytra-template-");
    writeFileSync(join(source, "a.txt"), "a");
    writeFileSync(join(source, "b.txt"), "b");
    const target = temporary("zaytra-render-");
    writeFileSync(join(target, "b.txt"), "mine");
    assert.throws(() => renderTemplate(source, target, {}), /already exist: b\.txt/);
    assert.equal(existsSync(join(target, "a.txt")), false);
    assert.equal(readFileSync(join(target, "b.txt"), "utf8"), "mine");
  });

  it("fails on an undefined variable", () => {
    const source = temporary("zaytra-template-");
    writeFileSync(join(source, "x.tmpl"), "{{missing}}");
    assert.throws(
      () => renderTemplate(source, temporary("zaytra-render-"), {}),
      /"missing" is not defined/,
    );
  });
});

describe("dependencies", () => {
  it("takes versions from the zaytra manifest and keeps declared ones", () => {
    const manifest = { dependencies: { graphql: "16.0.0" } };
    const added = addDependencies(manifest, { dependencies: ["graphql", "zod"] });
    assert.deepEqual(added, ["zod"]);
    assert.equal(manifest.dependencies.graphql, "16.0.0");
    assert.equal((manifest.dependencies as Record<string, string>).zod, versionOf("zod"));
    assert.throws(() => versionOf("left-pad"), /No version is known/);
  });

  it("takes ranges for an existing project from its installed zaytra", () => {
    const root = temporary("zaytra-installed-");
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "demo" }));
    mkdirSync(join(root, "node_modules", "zaytra"), { recursive: true });
    writeFileSync(
      join(root, "node_modules", "zaytra", "package.json"),
      JSON.stringify({
        name: "zaytra",
        version: "9.9.9",
        dependencies: {},
        devDependencies: { react: "^99.0.0" },
        peerDependencies: {},
        peerDependenciesMeta: {},
      }),
    );
    const manifest: { devDependencies?: Record<string, string> } = {};
    addDependencies(manifest, { devDependencies: ["react"] }, root);
    assert.equal(manifest.devDependencies?.react, "^99.0.0");
    assert.equal(versionOf("zaytra", root), "9.9.9");
    assert.notEqual(versionOf("react"), "^99.0.0");
  });
});

describe("zaytra create", () => {
  it("writes the project structure, package.json and .env with local secrets", async () => {
    const root = await minimalProject();
    for (const file of [
      "zaytra.yml",
      ".env.example",
      ".gitignore",
      ".dockerignore",
      "docker-compose.yml",
      "Dockerfile",
      "tsconfig.json",
      "eslint.config.js",
      "deploy/stage.yml",
      "docker/postgres/init.sql",
    ]) {
      assert.ok(existsSync(join(root, file)), file);
    }
    const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    assert.equal(manifest.name, "demo");
    assert.equal(manifest.dependencies.zaytra, versionOf("zaytra"));
    assert.equal(manifest.dependencies["@zaytra/cli"], versionOf("@zaytra/cli"));
    assert.ok(manifest.dependencies["@nestjs/core"], "required peers are declared");
    const env = readFileSync(join(root, ".env"), "utf8");
    assert.match(env, /^ADMIN_CONTEXT_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\\n/m);
    assert.match(env, /^SMTP_CREDENTIAL_MASTER_KEY='base64:/m);
    assert.match(readFileSync(join(root, "deploy/stage.yml"), "utf8"), /ghcr\.io\/your-org\/demo/);
  });

  it("SC-pj9a: sets up specs, agent instructions, the spec hook and the CI workflow", async () => {
    const root = await minimalProject();
    for (const file of [
      "AGENTS.md",
      "specs/index.md",
      "specs/canonical/.gitkeep",
      "specs/docs/index.md",
      ".github/workflows/validate.yml",
    ]) {
      assert.ok(existsSync(join(root, file)), file);
    }
    assert.equal(readFileSync(join(root, "CLAUDE.md"), "utf8"), "@AGENTS.md\n");
    const agents = readFileSync(join(root, "AGENTS.md"), "utf8");
    assert.match(agents, /^@specs\/AGENTS\.md$/m);
    assert.match(agents, /^@specs\/docs\/AGENTS\.md$/m);
    assert.ok(statSync(join(root, ".githooks/pre-commit")).mode & 0o100, "the hook is executable");
    assert.match(
      readFileSync(join(root, ".githooks/pre-commit"), "utf8"),
      /specs validate\n.*specs check-changes --staged/s,
    );
    const workflow = readFileSync(join(root, ".github/workflows/validate.yml"), "utf8");
    assert.match(workflow, /run: npm ci/);
    assert.match(workflow, /zaytra validate --base "origin\/\$\{\{ github\.base_ref \}\}"/);
    assert.match(workflow, /no-spec-change/);
    // SC-sx2j: specs/system/ is not committed, so CI writes it before validating.
    assert.ok(
      workflow.indexOf("zaytra specs sync") > 0 &&
        workflow.indexOf("zaytra specs sync") < workflow.indexOf("zaytra validate"),
    );
    assert.match(readFileSync(join(root, ".gitignore"), "utf8"), /^specs\/system\/$/m);
    // SC-pj9f: the agent skills are written on every install and are not committed.
    assert.match(
      readFileSync(join(root, ".gitignore"), "utf8"),
      /^\.claude\/skills\/zaytra-\*\/$/m,
    );
    assert.match(
      readFileSync(join(root, ".gitignore"), "utf8"),
      /^\.claude\/skills\/\.zaytra-skills\.json$/m,
    );
    assert.match(agents, /zaytra skills sync/);
    const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    assert.equal(manifest.scripts.postinstall, "zaytra setup");
    assert.equal(
      execFileSync("git", ["config", "core.hooksPath"], { cwd: root, encoding: "utf8" }).trim(),
      ".githooks",
    );
  });

  it("SC-sx2k: leaves the hooks of an enclosing repository alone", async () => {
    const parent = temporary("zaytra-parent-");
    execFileSync("git", ["init", "--quiet"], { cwd: parent });
    execFileSync("git", ["config", "core.hooksPath", ".husky"], { cwd: parent });
    const root = join(parent, "demo");
    await createProject(root, { template: "minimal", install: false, packageManager: "npm" });
    assert.equal(existsSync(join(root, ".git")), false, "no nested repository");
    assert.equal(
      execFileSync("git", ["config", "core.hooksPath"], { cwd: parent, encoding: "utf8" }).trim(),
      ".husky",
    );
    assert.equal(activateGitHooks(root), false, "setup does not touch the enclosing repository");
  });

  it("binds every placeholder of zaytra.yml in the deployment profile", async () => {
    const root = await minimalProject();
    const profile = parse(readFileSync(join(root, "deploy/stage.yml"), "utf8")) as {
      env: Record<string, string>;
      secrets: Record<string, unknown>;
    };
    // These values are substituted by the deployment generator itself.
    const generated = [
      "ZAYTRA_ENVIRONMENT",
      "ZAYTRA_RUNTIME",
      "ZAYTRA_INSTANCE",
      "TUNNEL_POD_CIDR",
    ];
    const bound = new Set([
      ...Object.keys(profile.env),
      ...Object.keys(profile.secrets),
      ...generated,
    ]);
    const placeholders = collectPlaceholders(
      parseConfigYaml(readFileSync(join(root, "zaytra.yml"), "utf8")),
    );
    assert.deepEqual(
      placeholders.filter((name) => !bound.has(name)),
      [],
    );
  });

  it("refuses a non-empty directory", async () => {
    const root = temporary("zaytra-create-");
    writeFileSync(join(root, "README.md"), "");
    await assert.rejects(
      createProject(root, { template: "minimal", install: false, packageManager: "npm" }),
      /is not empty/,
    );
  });

  it("keeps .env.example values and appends only missing secrets", () => {
    const rendered = renderDotenv("A=1\nB=2\n", { B: "x", C: "y" });
    assert.equal(
      rendered,
      "A=1\nB=2\n\n# Generated by zaytra create for local development; do not use in other environments.\nC='y'\n",
    );
  });
});

describe("zaytra add", () => {
  it("registers a service with the next free port, the db anchor and the runtime", async () => {
    const root = await minimalProject();
    const first = scaffoldService(root, "billing", PLATFORM);
    const second = scaffoldService(root, "crm-sync", PLATFORM);
    const config = readConfig(root);
    assert.equal(config.services.billing!.ports!.admin_graphql, 10100);
    assert.equal(config.services["crm-sync"]!.ports!.admin_graphql, 10101);
    assert.ok(config.services.billing!.db?.database, "db merges the shared anchor");
    assert.ok(config.runtimes[config.global.runtime]!.services.includes("crm-sync"));
    assert.match(readFileSync(join(root, "zaytra.yml"), "utf8"), /<<: \*db_default/);
    assert.ok(first.files.includes(join("services", "billing", "src", "service.ts")));
    assert.ok(first.files.includes("specs/canonical/services/billing/index.md"));
    assert.match(
      readFileSync(join(root, "specs/canonical/services/billing/index.md"), "utf8"),
      /^type: service\nstatus: draft|status: draft[\s\S]*implementation:\n {2}- services\/billing\/src\/service\.ts/m,
    );
    assert.ok(second.addedDependencies.length === 0, "dependencies are added once");
    assert.match(
      readFileSync(join(root, "services/billing/src/service.ts"), "utf8"),
      /defineServiceOptions/,
    );
    const servicePackage = JSON.parse(
      readFileSync(join(root, "services/billing/package.json"), "utf8"),
    );
    assert.equal(servicePackage.imports["#service"], "./src/generated/service.ts");
    for (const obsolete of [
      "runtime.ts",
      "runtime-declaration.ts",
      "billing.module.ts",
      "billing.service.ts",
      "api/graphql-admin/server.ts",
      "db/database.ts",
    ]) {
      assert.equal(existsSync(join(root, "services/billing/src", obsolete)), false, obsolete);
    }
    assert.ok(!first.addedDependencies.includes("@apollo/server"));
    assert.match(
      readFileSync(join(root, "services/crm-sync/src/models/schema.ts"), "utf8"),
      /pgSchema\("crm_sync"\)/,
    );
    const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    assert.ok(manifest.dependencies["@nestjs/common"]);
  });

  it("rejects names of platform and existing project units", async () => {
    const root = await minimalProject();
    assert.throws(() => scaffoldService(root, "iam", PLATFORM), /already used/);
    assert.throws(() => scaffoldApp(root, "zaytra-smtp", PLATFORM), /already used/);
    scaffoldService(root, "billing", PLATFORM);
    assert.throws(() => registerService(root, "billing", { adminGraphql: true }), /already exists/);
    assert.throws(() => scaffoldService(root, "billing", PLATFORM), /already exists/);
  });

  it("enables an App and adds UI to the App or to a service", async () => {
    const root = await minimalProject();
    scaffoldApp(root, "crm", PLATFORM);
    assert.equal(readConfig(root).services.apps.applications.crm!.enabled, true);
    assert.throws(() => registerApp(root, "crm"), /already exists/);
    assert.match(readFileSync(join(root, "apps/crm/app.manifest.ts"), "utf8"), /"crm"/);

    const appUi = scaffoldAdmin(root, "crm", { kind: "app", name: "crm" }, PLATFORM);
    assert.equal(appUi.directory, join("apps", "crm", "admin"));
    // SC-pj8k: every library the shell shares with modules is installed for typecheck.
    const devDependencies = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
      .devDependencies as Record<string, string>;
    for (const name of ["react-hook-form", "ag-grid-community", "ag-grid-react", "antd-style"]) {
      assert.ok(devDependencies[name], `${name} is added`);
    }
    assert.doesNotMatch(
      readFileSync(join(root, "apps/crm/admin/extension.ts"), "utf8"),
      /service:/,
    );

    const known = { ...PLATFORM, services: new Set([...PLATFORM.services, "billing"]) };
    scaffoldAdmin(root, "billing", { kind: "service", name: "billing" }, known);
    assert.match(
      readFileSync(join(root, "admin/billing/extension.ts"), "utf8"),
      /service: "billing"/,
    );
    assert.throws(
      () => scaffoldAdmin(root, "other", { kind: "service", name: "missing" }, known),
      /is not found/,
    );
    assert.throws(
      () => scaffoldAdmin(root, "other", { kind: "app", name: "missing" }, known),
      /is not found/,
    );
  });

  it("keeps comments of zaytra.yml", async () => {
    const root = await minimalProject();
    const before = readFileSync(join(root, "zaytra.yml"), "utf8");
    const comments = before.split("\n").filter((line) => line.trimStart().startsWith("#"));
    scaffoldService(root, "billing", PLATFORM);
    const afterText = readFileSync(join(root, "zaytra.yml"), "utf8");
    for (const comment of comments) {
      assert.ok(afterText.includes(comment.trim()), comment);
    }
    assert.ok(parse(afterText, { merge: true }));
  });
});
