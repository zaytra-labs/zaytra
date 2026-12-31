import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { parseEnv } from "node:util";
import {
  clearConfigCache,
  collectPlaceholders,
  getConfig,
  parseConfigYaml,
} from "@zaytra/service-config";
import { parse } from "yaml";
import { discoverAdminModules } from "../admin/discovery.js";
import { activateGitHooks } from "../commands/setup.js";
import { validateSpecs } from "../specs/canonical.js";
import { createProject } from "./create.js";
import { addDependencies, versionOf } from "./dependencies.js";
import { initializeDevelopmentEnv, renderDotenv } from "./env.js";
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
  services: new Set(["iam", "media", "apps", "billing"]),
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
      iam: { application_auth_http: { external_paths: string[] } };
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
    for (const name of ["Reports", "crm_sync", "1st", "crm-", "-crm", "crm--sync"]) {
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
  it("SC-pj8a: writes the project structure, package.json and .env with local secrets", async () => {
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
    ]) {
      assert.ok(existsSync(join(root, file)), file);
    }
    const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    assert.equal(manifest.name, "demo");
    assert.equal(manifest.dependencies.zaytra, versionOf("zaytra"));
    assert.equal(manifest.dependencies["@zaytra/cli"], versionOf("@zaytra/cli"));
    assert.equal(manifest.engines.node, "^22.23.5 || ^24.11.0 || >=26.0.0");
    const platform = JSON.parse(
      readFileSync(new URL("../../../zaytra/package.json", import.meta.url), "utf8"),
    );
    const cli = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
    assert.equal(manifest.engines.node, platform.engines.node);
    assert.equal(platform.engines.node, cli.engines.node);
    assert.equal(manifest.dependencies["@zaytra/cli"], platform.dependencies["@zaytra/cli"]);
    const { runtimes } = readConfig(root);
    const assigned = Object.values(runtimes).flatMap(({ services }) => services);
    assert.equal(assigned.filter((name) => name === "iam").length, 1);
    assert.ok(!assigned.includes("project"));
    assert.ok(manifest.dependencies["@nestjs/core"], "required peers are declared");
    const env = readFileSync(join(root, ".env"), "utf8");
    assert.match(env, /^ADMIN_CONTEXT_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\\n/m);
    assert.match(env, /^SMTP_CREDENTIAL_MASTER_KEY='base64:/m);
    assert.match(env, /^IAM_APPLICATION_AUTH_ROOT_KEYS=./m);
    const local = parseEnv(env);
    assert.equal(local.IAM_REQUIRE_EMAIL_VERIFICATION, "false");
    assert.equal(local.IAM_PLATFORM_SMTP_URL, undefined);
    assert.equal(local.IAM_PLATFORM_EMAIL_FROM, undefined);
    assert.equal(local.IAM_LOCAL_MAILPIT, undefined);
    const example = readFileSync(join(root, ".env.example"), "utf8");
    assert.ok(example.includes("# IAM_PLATFORM_SMTP_URL=smtp://127.0.0.1:1025"));
    assert.ok(example.includes("# IAM_PLATFORM_EMAIL_FROM=accounts@example.test"));
    assert.ok(example.includes("# IAM_LOCAL_MAILPIT=true"));
    assert.match(readFileSync(join(root, "deploy/stage.yml"), "utf8"), /ghcr\.io\/your-org\/demo/);
  });

  it("SC-pjzz publishes authentication routes and only platform discovery", async () => {
    const root = await minimalProject();
    const config = readConfig(root);
    assert.deepEqual(config.services.iam.application_auth_http.external_paths, [
      "/auth/platform/*",
      "/.well-known/oauth-authorization-server/auth/platform",
      "/auth/applications/:applicationId/*",
    ]);
    const profile = parse(readFileSync(join(root, "deploy/stage.yml"), "utf8")) as {
      routes: { service: string; port: number; pathPrefix: string }[];
    };
    const prefixes = profile.routes
      .filter((route) => route.service === "runtime-monolith" && route.port === 10010)
      .map((route) => route.pathPrefix);
    assert.deepEqual(prefixes.toSorted(), [
      "/.well-known/oauth-authorization-server/auth/platform",
      "/auth/applications/",
      "/auth/platform/",
    ]);
  });

  it("SC-7zrh: generates stable independent Admin credentials without logging them", async () => {
    const root = join(temporary("zaytra-private-"), "demo");
    const logs: string[] = [];
    const create = () =>
      createProject(root, {
        template: "minimal",
        install: false,
        packageManager: "npm",
        log: (entry) => logs.push(entry),
      });
    await create();
    const read = (name: string) => parseEnv(readFileSync(join(root, name), "utf8"));
    const env = read(".env");
    const admin = read(".env.admin");
    const config = parse(readFileSync(join(root, "zaytra.yml"), "utf8"));
    assert.equal(config.admin.auth.client_ip_header, undefined);
    const kid = admin.ADMIN_AUTH_ACTIVE_COOKIE_KID!;
    const key = JSON.parse(admin.ADMIN_AUTH_COOKIE_KEYS!)[kid] as string;
    const secret = env.ADMIN_AUTH_CLIENT_SECRET!;
    assert.ok(secret === admin.ADMIN_AUTH_CLIENT_SECRET);
    assert.ok(!Buffer.from(key, "base64").equals(Buffer.from(secret, "base64url")));
    assert.equal(Buffer.from(secret, "base64url").length, 32);
    assert.equal(Buffer.from(key, "base64").length, 32);
    assert.equal(env.ADMIN_AUTH_COOKIE_KEYS, undefined);
    assert.equal(env.ADMIN_AUTH_ACTIVE_COOKIE_KID, undefined);
    for (const file of [".env", ".env.admin"]) {
      if (process.platform !== "win32") {
        assert.equal(statSync(join(root, file)).mode & 0o777, 0o600);
      }
      execFileSync("git", ["check-ignore", "--quiet", file], { cwd: root });
    }
    await assert.rejects(create);
    assert.ok(read(".env").ADMIN_AUTH_CLIENT_SECRET === secret);
    assert.ok(read(".env.admin").ADMIN_AUTH_COOKIE_KEYS === admin.ADMIN_AUTH_COOKIE_KEYS);
    assert.ok(logs.every((line) => !line.includes(secret) && !line.includes(key)));
  });

  it("SC-pj8m: starts one local database and keeps storage traffic inside Compose", async () => {
    const root = await minimalProject();
    const env = readFileSync(join(root, ".env"), "utf8");
    const { services } = parse(readFileSync(join(root, "docker-compose.yml"), "utf8"));
    assert.equal(existsSync(join(root, "docker/postgres/init.sql")), false);
    assert.equal(services.postgres.volumes, undefined);
    assert.equal(services.postgres.environment.POSTGRES_DB, "${PGDATABASE:-}");
    assert.doesNotMatch(env, /^PGDATABASE=/m);
    assert.doesNotMatch(env, /^DBOS_DATABASE_URL=/m);
    assert.ok(!collectPlaceholders(readConfig(root)).includes("DBOS_DATABASE_URL"));
    assert.doesNotMatch(
      readFileSync(join(root, "deploy/stage.yml"), "utf8"),
      /^  DBOS_DATABASE_URL:/m,
    );
    assert.deepEqual(services.s3.ports, ["9000:9000"]);
    assert.deepEqual(services.s3.healthcheck.test.slice(0, 4), ["CMD", "wget", "-Y", "off"]);
    assert.equal(services["s3-init"].environment.NO_PROXY, "s3");
    assert.equal(services["s3-init"].environment.no_proxy, "s3");
    assert.match(
      readFileSync(join(root, "README.md"), "utf8"),
      /npx zaytra build\n.*ZAYTRA_MODE=edge/s,
    );
  });

  it("SC-pj8m: uses postgres for an absent or empty database override", async () => {
    const root = await minimalProject();
    const env = parseEnv(readFileSync(join(root, ".env"), "utf8"));
    const previous = process.env;
    try {
      process.env = { ...env, CONFIG_FILE: join(root, "zaytra.yml") };
      for (const override of [undefined, ""]) {
        if (override === undefined) {
          delete process.env.PGDATABASE;
        } else {
          process.env.PGDATABASE = override;
        }
        clearConfigCache();
        const config = getConfig();
        assert.equal(config.services.apps.db?.database, "postgres");
        assert.equal(new URL(config.workflows!.dbos_database_url).pathname, "/postgres");
      }
    } finally {
      process.env = previous;
      clearConfigCache();
    }
  });

  it("SC-pj8r: inherits the project connection without inheriting the service schema", async () => {
    const root = await minimalProject();
    const env = parseEnv(readFileSync(join(root, ".env"), "utf8"));
    const previous = process.env;
    try {
      process.env = {
        ...env,
        CONFIG_FILE: join(root, "zaytra.yml"),
        PGDATABASE: "myapp",
        PGPASSWORD: "p@ss/$&",
      };
      clearConfigCache();
      const config = getConfig();
      assert.equal(config.services.apps.db?.database, "myapp");
      const url = new URL(config.workflows!.dbos_database_url);
      assert.equal(url.pathname, "/myapp");
      assert.equal(decodeURIComponent(url.password), "p@ss/$&");
      assert.equal(url.searchParams.get("sslmode"), "disable");
      assert.equal(url.searchParams.get("channel_binding"), "disable");
      assert.ok(!url.searchParams.has("schema"));
    } finally {
      process.env = previous;
      clearConfigCache();
    }
  });

  it("SC-pj8s: a direct workflow URL only overrides the system database", async () => {
    const root = await minimalProject();
    const env = parseEnv(readFileSync(join(root, ".env"), "utf8"));
    const previous = process.env;
    const direct = "postgresql://db.example.org:5433/workflows?sslmode=require";
    try {
      process.env = {
        ...env,
        CONFIG_FILE: join(root, "zaytra.yml"),
        PGDATABASE: "myapp",
        DBOS_DATABASE_URL: direct,
      };
      clearConfigCache();
      const config = getConfig();
      assert.equal(config.services.apps.db?.database, "myapp");
      assert.equal(config.workflows?.dbos_database_url, direct);

      const file = join(root, "zaytra.yml");
      const source = readFileSync(file, "utf8");
      for (const [field, expected] of [
        ["", direct],
        ["  dbos_database_url:", direct],
        ['  dbos_database_url: ""', direct],
        ["  dbos_database_url: postgresql://db/explicit", "postgresql://db/explicit"],
      ] as const) {
        writeFileSync(file, source.replace(/^  dbos_database_url:.*$/m, field));
        clearConfigCache();
        assert.equal(getConfig().workflows?.dbos_database_url, expected);
      }
      delete process.env.DBOS_DATABASE_URL;
      writeFileSync(file, source.replace(/^  dbos_database_url:.*$/m, "  dbos_database_url:"));
      clearConfigCache();
      assert.equal(new URL(getConfig().workflows!.dbos_database_url).pathname, "/myapp");
    } finally {
      process.env = previous;
      clearConfigCache();
    }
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
    for (const [hook, command] of [
      ["pre-commit", /specs validate\n/],
      ["commit-msg", /specs check-changes --staged --message "\$1" /],
    ] as const) {
      const path = join(root, ".githooks", hook);
      assert.ok(statSync(path).mode & 0o100, `${hook} is executable`);
      assert.match(readFileSync(path, "utf8"), command);
    }
    const workflow = readFileSync(join(root, ".github/workflows/validate.yml"), "utf8");
    assert.match(workflow, /run: npm ci/);
    assert.match(workflow, /zaytra validate --base "origin\/\$\{\{ github\.base_ref \}\}"/);
    // SC-sx2j: specs/system/ is not committed, so CI writes it before validating.
    assert.ok(
      workflow.indexOf("zaytra specs sync") > 0 &&
        workflow.indexOf("zaytra specs sync") < workflow.indexOf("zaytra validate"),
    );
    assert.match(readFileSync(join(root, ".gitignore"), "utf8"), /^specs\/system\/$/m);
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

  it("SC-pj8b: refuses a non-empty directory", async () => {
    const root = temporary("zaytra-create-");
    writeFileSync(join(root, "README.md"), "");
    await assert.rejects(
      createProject(root, { template: "minimal", install: false, packageManager: "npm" }),
      /is not empty/,
    );
    assert.deepEqual(readdirSync(root), ["README.md"]);
    assert.equal(readFileSync(join(root, "README.md"), "utf8"), "");
  });

  it("keeps .env.example values and appends only missing secrets", () => {
    const rendered = renderDotenv("A=1\nB=2\n", { B: "x", C: "y" });
    assert.equal(
      rendered,
      "A=1\nB=2\n\n# Generated by zaytra for local development; do not use in other environments.\nC='y'\n",
    );
  });
});

describe("zaytra add", () => {
  it("SC-pj8c SC-pj9b: registers a service with the next free port, the db anchor and the runtime", async () => {
    const root = await minimalProject();
    const comments = readFileSync(join(root, "zaytra.yml"), "utf8").match(/^ *#.*$/gm) ?? [];
    const first = scaffoldService(root, "reports", PLATFORM);
    const second = scaffoldService(root, "crm-sync", PLATFORM);
    const config = readConfig(root);
    assert.equal(config.services.reports!.ports!.admin_graphql, 10100);
    assert.equal(config.services["crm-sync"]!.ports!.admin_graphql, 10101);
    assert.ok(config.services.reports!.db?.database, "db merges the shared anchor");
    assert.deepEqual(config.services["crm-sync"]!.db, config.services.reports!.db);
    for (const name of ["reports", "crm-sync"]) {
      assert.ok(config.runtimes[config.global.runtime]!.services.includes(name));
    }
    const updated = readFileSync(join(root, "zaytra.yml"), "utf8");
    assert.ok(comments.length > 0 && comments.every((comment) => updated.includes(comment)));
    assert.match(readFileSync(join(root, "zaytra.yml"), "utf8"), /<<: \*db_default/);
    assert.ok(first.files.includes(join("services", "reports", "src", "service.ts")));
    assert.ok(first.files.includes("specs/canonical/services/reports/index.md"));
    const reportsSpec = readFileSync(
      join(root, "specs/canonical/services/reports/index.md"),
      "utf8",
    );
    assert.match(
      reportsSpec,
      /^type: service[\s\S]*implementation:\n {2}- services\/reports\/src\/service\.ts/m,
    );
    assert.doesNotMatch(reportsSpec, /^status:/m);
    // `zaytra setup` writes the delivered rules on install.
    writeFileSync(join(root, "specs/AGENTS.md"), "# Rules\n");
    assert.doesNotThrow(() => validateSpecs(root));
    assert.ok(second.addedDependencies.length === 0, "dependencies are added once");
    assert.match(
      readFileSync(join(root, "services/reports/src/service.ts"), "utf8"),
      /defineServiceOptions/,
    );
    const servicePackage = JSON.parse(
      readFileSync(join(root, "services/reports/package.json"), "utf8"),
    );
    assert.equal(servicePackage.imports["#service"], "./src/generated/service.ts");
    for (const obsolete of [
      "runtime.ts",
      "runtime-declaration.ts",
      "reports.module.ts",
      "reports.service.ts",
      "api/graphql-admin/server.ts",
      "db/database.ts",
    ]) {
      assert.equal(existsSync(join(root, "services/reports/src", obsolete)), false, obsolete);
    }
    assert.ok(!first.addedDependencies.includes("@apollo/server"));
    assert.match(
      readFileSync(join(root, "services/crm-sync/src/models/schema.ts"), "utf8"),
      /pgSchema\("crm_sync"\)/,
    );
    const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    assert.ok(manifest.dependencies["@nestjs/common"]);
  });

  it("SC-pj8d: rejects a name that is not kebab-case and creates nothing", async () => {
    const root = await minimalProject();
    const before = readdirSync(root, { recursive: true }).sort();
    const config = readFileSync(join(root, "zaytra.yml"), "utf8");
    assert.throws(() => scaffoldService(root, "Reports", PLATFORM), /kebab-case/);
    assert.deepEqual(readdirSync(root, { recursive: true }).sort(), before);
    assert.equal(readFileSync(join(root, "zaytra.yml"), "utf8"), config);
  });

  it("SC-pj8e: rejects names of platform and existing project units", async () => {
    const root = await minimalProject();
    const config = readFileSync(join(root, "zaytra.yml"), "utf8");
    assert.throws(() => scaffoldService(root, "iam", PLATFORM), /already used/);
    assert.equal(existsSync(join(root, "services/iam")), false);
    assert.equal(readFileSync(join(root, "zaytra.yml"), "utf8"), config);
    assert.throws(() => scaffoldService(root, "billing", PLATFORM), /already used/);
    assert.throws(() => scaffoldApp(root, "zaytra-smtp", PLATFORM), /already used/);
    scaffoldService(root, "reports", PLATFORM);
    assert.throws(() => registerService(root, "reports", { adminGraphql: true }), /already exists/);
    assert.throws(() => scaffoldService(root, "reports", PLATFORM), /already exists/);
  });

  it("SC-pj8f SC-pj8g SC-pj8k: enables an App and adds UI to the App or to a service", async () => {
    const root = await minimalProject();
    scaffoldApp(root, "crm", PLATFORM);
    assert.equal(readConfig(root).services.apps.applications.crm!.enabled, true);
    assert.throws(() => registerApp(root, "crm"), /already exists/);
    assert.match(readFileSync(join(root, "apps/crm/app.manifest.ts"), "utf8"), /"crm"/);

    const appUi = scaffoldAdmin(root, "crm", { kind: "app", name: "crm" }, PLATFORM);
    assert.equal(appUi.directory, join("apps", "crm", "admin"));
    // Every library the shell shares with modules is installed for typecheck.
    const devDependencies = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
      .devDependencies as Record<string, string>;
    for (const name of ["react-hook-form", "ag-grid-community", "ag-grid-react", "react-intl"]) {
      assert.ok(devDependencies[name], `${name} is added`);
    }
    assert.doesNotMatch(
      readFileSync(join(root, "apps/crm/admin/extension.ts"), "utf8"),
      /service:/,
    );

    const known = { ...PLATFORM, services: new Set([...PLATFORM.services, "reports"]) };
    scaffoldAdmin(root, "reports", { kind: "service", name: "reports" }, known);
    assert.match(
      readFileSync(join(root, "admin/reports/extension.ts"), "utf8"),
      /service: "reports"/,
    );
    assert.throws(
      () => scaffoldAdmin(root, "other", { kind: "service", name: "missing" }, known),
      /is not found/,
    );
    assert.throws(
      () => scaffoldAdmin(root, "other", { kind: "app", name: "missing" }, known),
      /is not found/,
    );
    assert.equal(existsSync(join(root, "admin/other")), false);
    assert.equal(existsSync(join(root, "apps/missing")), false);
    // `zaytra admin build` takes the module of the App by its directory.
    assert.deepEqual(
      discoverAdminModules({ root, framework: false }).map(({ module, kind }) => [module, kind]),
      [
        ["reports", "service"],
        ["crm", "app"],
      ],
    );
  });

  it("keeps comments of zaytra.yml", async () => {
    const root = await minimalProject();
    const before = readFileSync(join(root, "zaytra.yml"), "utf8");
    const comments = before.split("\n").filter((line) => line.trimStart().startsWith("#"));
    scaffoldService(root, "reports", PLATFORM);
    const afterText = readFileSync(join(root, "zaytra.yml"), "utf8");
    for (const comment of comments) {
      assert.ok(afterText.includes(comment.trim()), comment);
    }
    assert.ok(parse(afterText, { merge: true }));
  });
});

it("SC-ev81: initializes a clone once and keeps the shared secret when one file is missing", () => {
  const root = temporary("zaytra-env-");
  const read = (file: string) => readFileSync(join(root, file), "utf8");
  writeFileSync(join(root, ".env.example"), "PGUSER=demo\n");
  assert.deepEqual(initializeDevelopmentEnv(root), [".env", ".env.admin"]);
  const env = read(".env");
  const admin = read(".env.admin");
  const secret = parseEnv(env).ADMIN_AUTH_CLIENT_SECRET;
  assert.ok(secret);
  assert.equal(parseEnv(env).PGUSER, "demo");
  assert.equal(parseEnv(admin).ADMIN_AUTH_CLIENT_SECRET, secret);
  assert.ok(parseEnv(admin).ADMIN_AUTH_COOKIE_KEYS);
  assert.equal(parseEnv(env).ADMIN_AUTH_COOKIE_KEYS, undefined);
  assert.deepEqual(initializeDevelopmentEnv(root), []);
  assert.equal(read(".env"), env);
  assert.equal(read(".env.admin"), admin);
  for (const file of [".env.admin", ".env"]) {
    assert.equal(statSync(join(root, file)).mode & 0o777, 0o600);
    rmSync(join(root, file));
    assert.deepEqual(initializeDevelopmentEnv(root), [file]);
    assert.equal(parseEnv(read(file)).ADMIN_AUTH_CLIENT_SECRET, secret);
  }
  writeFileSync(join(root, ".env.admin"), `ADMIN_AUTH_CLIENT_SECRET=${secret}_`);
  assert.throws(() => initializeDevelopmentEnv(root), /differs/);
  rmSync(join(root, ".env.admin"));
  writeFileSync(join(root, ".env"), "PGUSER=original");
  assert.throws(() => initializeDevelopmentEnv(root), /ADMIN_AUTH_CLIENT_SECRET/);
  assert.equal(read(".env"), "PGUSER=original");
  assert.ok(!existsSync(join(root, ".env.admin")));
});

it("SC-ev81: rejects short client secrets before writing either missing file", () => {
  for (const source of [".env.example", ".env", ".env.admin"]) {
    const root = temporary("zaytra-env-");
    const invalid = "ADMIN_AUTH_CLIENT_SECRET=" + "a".repeat(42);
    writeFileSync(join(root, ".env.example"), "PGUSER=demo");
    writeFileSync(join(root, source), invalid);
    assert.throws(
      () => initializeDevelopmentEnv(root),
      (error: Error) =>
        error.message.includes("ADMIN_AUTH_CLIENT_SECRET") &&
        !error.message.includes("a".repeat(42)),
    );
    assert.equal(readFileSync(join(root, source), "utf8"), invalid);
    for (const file of [".env", ".env.admin"]) {
      assert.equal(existsSync(join(root, file)), file === source);
    }
  }
});
