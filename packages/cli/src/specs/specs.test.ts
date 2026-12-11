import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, describe, it } from "node:test";
import {
  composeSpec,
  compositionSpecSource,
  loadCanonicalSpecs,
  newSpecId,
  validateSpecs,
} from "./canonical.js";
import { checkSpecChanges, evaluateChanges } from "./changes.js";
import {
  assertManagedSpecs,
  dropUndeliveredLinks,
  managedSpecDrift,
  packagePlatformSpecs,
  rewriteSystemLinks,
  syncSpecs,
} from "./distribution.js";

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

function write(root: string, path: string, content: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

function spec(options: {
  id: string;
  title: string;
  type?: string;
  status?: string;
  includes?: [string, string][];
  implementation?: string[];
  requirements?: string;
}): string {
  return [
    "---",
    `id: "${options.id}"`,
    `type: ${options.type ?? "shared"}`,
    `title: ${options.title}`,
    `status: ${options.status ?? "draft"}`,
    ...(options.implementation
      ? ["implementation:", ...options.implementation.map((path) => `  - ${path}`)]
      : []),
    ...(options.includes
      ? [
          "includes:",
          ...options.includes.flatMap(([id, ref]) => [
            `  - spec: "${id}"`,
            `    ref: "[[${ref}]]"`,
          ]),
        ]
      : []),
    "---",
    "",
    ...(options.requirements ? ["## Requirements", "", options.requirements] : []),
  ].join("\n");
}

function rule(br: string, sc: string): string {
  return `### ${br} — A rule\n\nThe system must do it.\n\n#### ${sc} — A scenario\n\nA member does it and sees the result.\n`;
}

/** A platform monorepo with one shared spec, one service spec and docs. */
function platform(): string {
  const root = temporary("zaytra-platform-");
  write(root, "specs/AGENTS.md", "# Rules\n");
  write(root, "specs/docs/AGENTS.md", "# Docs rules\n");
  write(root, "specs/schema/spec.schema.json", "{}\n");
  write(
    root,
    "specs/canonical/shared/tenant-isolation.md",
    spec({ id: "t9b6", title: "Tenant isolation", requirements: rule("BR-ti01", "SC-ti01") }),
  );
  write(
    root,
    "specs/canonical/services/iam/index.md",
    spec({
      id: "iam0",
      type: "service",
      title: "IAM",
      includes: [["t9b6", "specs/canonical/shared/tenant-isolation"]],
    }),
  );
  write(
    root,
    "specs/docs/architecture/public.md",
    "---\ndistribution: public\n---\n\n# Public\n\nSee [[specs/canonical/shared/tenant-isolation]].\n",
  );
  write(root, "specs/docs/architecture/internal.md", "# Internal\n");
  write(root, "services/iam/src/index.ts", "export {};\n");
  return root;
}

/** A customer project synced with the package built from `platform()`. */
function customer(packageSpecs: string): string {
  const root = temporary("zaytra-customer-");
  syncSpecs(root, packageSpecs);
  write(root, "services/billing/src/service.ts", "export {};\n");
  write(
    root,
    "specs/canonical/services/billing/index.md",
    spec({
      id: "t9b6",
      type: "service",
      title: "Billing",
      implementation: ["services/billing/src/service.ts"],
      includes: [["zaytra:t9b6", "specs/system/canonical/shared/tenant-isolation"]],
      requirements: rule("BR-ti01", "SC-ti01"),
    }),
  );
  return root;
}

function packaged(): { platformRoot: string; packageSpecs: string } {
  const platformRoot = platform();
  const packageSpecs = join(temporary("zaytra-package-"), "specs");
  packagePlatformSpecs(platformRoot, packageSpecs);
  return { platformRoot, packageSpecs };
}

describe("platform specs package", () => {
  it("SC-sx2a: delivers the rules, the schema, every canonical spec and only public documents", () => {
    const { platformRoot, packageSpecs } = packaged();
    assert.deepEqual(packagePlatformSpecs(platformRoot, packageSpecs), [
      "AGENTS.md",
      "canonical/services/iam/index.md",
      "canonical/shared/tenant-isolation.md",
      "docs/AGENTS.md",
      "docs/architecture/public.md",
      "schema/spec.schema.json",
    ]);
  });

  it("rewrites wiki links into the system layer", () => {
    assert.equal(
      rewriteSystemLinks("[[specs/canonical/a]] [[specs/docs/b|B]] [[specs/AGENTS]]"),
      "[[specs/system/canonical/a]] [[specs/system/docs/b|B]] [[specs/AGENTS]]",
    );
    // The rules files keep their paths in every project.
    assert.equal(
      rewriteSystemLinks(
        "[[specs/docs/AGENTS]] [[specs/docs/AGENTS|rules]] [[specs/docs/AGENTS-x]]",
      ),
      "[[specs/docs/AGENTS]] [[specs/docs/AGENTS|rules]] [[specs/system/docs/AGENTS-x]]",
    );
  });
});

describe("specs sync", () => {
  it("SC-sx2b: writes the managed files and the system layer, and removes files zaytra no longer delivers", () => {
    const { packageSpecs } = packaged();
    const root = temporary("zaytra-sync-");
    write(root, "specs/system/canonical/old.md", "stale\n");
    const result = syncSpecs(root, packageSpecs);
    assert.deepEqual(result.removed, ["specs/system/canonical/old.md"]);
    assert.equal(readFileSync(join(root, "specs/AGENTS.md"), "utf8"), "# Rules\n");
    assert.match(
      readFileSync(join(root, "specs/system/canonical/services/iam/index.md"), "utf8"),
      /\[\[specs\/system\/canonical\/shared\/tenant-isolation\]\]/,
    );
    assert.ok(existsSync(join(root, "specs/system/docs/architecture/public.md")));
    assert.ok(!existsSync(join(root, "specs/system/docs/architecture/internal.md")));
    assert.ok(!existsSync(join(root, "specs/system/docs/AGENTS.md")));
    assert.deepEqual(managedSpecDrift(root, packageSpecs), []);
    assert.equal(syncSpecs(root, packageSpecs).written.length, 0);
  });

  it("SC-sx2d: reports edited managed files until the next sync", () => {
    const { packageSpecs } = packaged();
    const root = temporary("zaytra-drift-");
    syncSpecs(root, packageSpecs);
    writeFileSync(join(root, "specs/AGENTS.md"), "# Edited\n");
    write(root, "specs/system/canonical/extra.md", "extra\n");
    assert.deepEqual(managedSpecDrift(root, packageSpecs), [
      "specs/AGENTS.md differs",
      "specs/system/canonical/extra.md is not delivered by zaytra",
    ]);
    assert.throws(
      () => assertManagedSpecs(root, packageSpecs, "1.0.0"),
      /do not match zaytra 1\.0\.0.*run zaytra specs sync/,
    );
  });
});

describe("sync of specs/system only", () => {
  it("SC-sx2l: keeps an edit to the committed rules visible to validation", () => {
    const { packageSpecs } = packaged();
    const root = temporary("zaytra-system-only-");
    syncSpecs(root, packageSpecs);
    writeFileSync(join(root, "specs/AGENTS.md"), "# Edited\n");
    rmSync(join(root, "specs/system"), { recursive: true });
    const result = syncSpecs(root, packageSpecs, { systemOnly: true });
    assert.ok(result.written.every((path) => path.startsWith("specs/system/")));
    assert.equal(readFileSync(join(root, "specs/AGENTS.md"), "utf8"), "# Edited\n");
    assert.deepEqual(managedSpecDrift(root, packageSpecs), ["specs/AGENTS.md differs"]);
  });
});

describe("layers", () => {
  it("validates a customer project that includes platform specs with zaytra:", () => {
    const { packageSpecs } = packaged();
    const root = customer(packageSpecs);
    const summary = validateSpecs(root, {
      checkManaged: () => assertManagedSpecs(root, packageSpecs, "1.0.0"),
    });
    // The project reuses platform IDs: IDs are unique within a layer.
    assert.deepEqual(summary, { specs: 1, requirements: 1, scenarios: 1, systemSpecs: 2 });
  });

  it("SC-sx2c: composes platform requirements as zaytra:BR-<id>, read-only", () => {
    const { packageSpecs } = packaged();
    const root = customer(packageSpecs);
    const output = composeSpec(root, "t9b6", loadCanonicalSpecs(root));
    assert.match(output, /- zaytra:t9b6 \(read-only\): \[\[specs\/system\/canonical\/shared/);
    assert.match(output, /<!-- source: zaytra:t9b6 \(read-only\) -->\n\n### zaytra:BR-ti01/);
    assert.match(output, /#### zaytra:SC-ti01/);
    assert.match(output, /<!-- source: t9b6 -->\n\n### BR-ti01/);
    assert.match(composeSpec(root, "zaytra:iam0", loadCanonicalSpecs(root)), /zaytra:BR-ti01/);
  });

  it("SC-sx2m: an accepted project spec includes a draft platform spec", () => {
    const { packageSpecs } = packaged();
    const root = customer(packageSpecs);
    const path = join(root, "specs/canonical/services/billing/index.md");
    writeFileSync(path, readFileSync(path, "utf8").replace("status: draft", "status: accepted"));
    write(root, "services/billing/src/billing.test.ts", "// SC-ti01\n");
    assert.equal(validateSpecs(root).specs, 1);
    write(
      root,
      "specs/canonical/shared/draft.md",
      spec({ id: "dr01", title: "Draft", requirements: rule("BR-dr01", "SC-dr01") }),
    );
    writeFileSync(
      path,
      readFileSync(path, "utf8").replace(
        "includes:\n",
        'includes:\n  - spec: "dr01"\n    ref: "[[specs/canonical/shared/draft]]"\n',
      ),
    );
    assert.throws(() => validateSpecs(root), /accepted spec includes non-accepted dr01/);
  });

  it("asks for a sync when a platform spec is missing", () => {
    const { packageSpecs } = packaged();
    const root = customer(packageSpecs);
    rmSync(join(root, "specs/system"), { recursive: true });
    assert.throws(
      () => validateSpecs(root),
      /specs\/system\/canonical\/shared\/tenant-isolation'; run zaytra specs sync/,
    );
  });

  it("keeps specs/system/ empty in the framework monorepo", () => {
    const root = platform();
    assert.equal(validateSpecs(root, { framework: true }).systemSpecs, 0);
    write(root, "specs/system/canonical/x.md", "x\n");
    assert.throws(() => validateSpecs(root, { framework: true }), /must be empty/);
  });
});

describe("project rules", () => {
  it("requires every implementation path to exist", () => {
    const root = platform();
    write(
      root,
      "specs/canonical/services/iam/index.md",
      spec({
        id: "iam0",
        type: "service",
        title: "IAM",
        implementation: ["services/iam/src/gone.ts"],
      }),
    );
    assert.throws(
      () => validateSpecs(root),
      /implementation path 'services\/iam\/src\/gone.ts' does not exist/,
    );
  });

  it("SC-sx2e: requires a composition spec for every service and App", () => {
    const root = platform();
    write(root, "services/billing/src/service.ts", "export {};\n");
    write(root, "apps/crm/app.manifest.ts", "export {};\n");
    assert.throws(
      () => validateSpecs(root),
      /services\/billing needs specs\/canonical\/services\/billing\/index.md, apps\/crm needs specs\/canonical\/apps\/crm\/index.md/,
    );
  });

  it("finds scenario tests in apps/", () => {
    const root = platform();
    write(
      root,
      "specs/canonical/shared/tenant-isolation.md",
      spec({
        id: "t9b6",
        title: "Tenant isolation",
        status: "accepted",
        requirements: rule("BR-ti01", "SC-ti01"),
      }),
    );
    assert.throws(() => validateSpecs(root), /SC-ti01 has no test link/);
    write(root, "apps/crm/src/crm.test.ts", "// SC-ti01\n");
    assert.doesNotThrow(() => validateSpecs(root));
  });

  it("accepts the distribution key only as 'distribution: public'", () => {
    const root = platform();
    for (const declaration of [
      'distribution: "public"',
      '"distribution": public',
      "'distribution': 'public'",
    ]) {
      write(root, "specs/docs/architecture/quoted.md", `---\n${declaration}\n---\n\n# Quoted\n`);
      assert.throws(() => validateSpecs(root), /exactly as 'distribution: public'/, declaration);
    }
    write(
      root,
      "specs/docs/architecture/quoted.md",
      "---\ndistribution: public\n---\n\n# Quoted\n",
    );
    assert.doesNotThrow(() => validateSpecs(root));
  });

  it("forbids links from a public document to a document that is not public", () => {
    const root = platform();
    write(
      root,
      "specs/docs/architecture/public.md",
      "---\ndistribution: public\n---\n\n# Public\n\nSee [[specs/docs/architecture/internal]].\n",
    );
    assert.throws(
      () => validateSpecs(root),
      /links to 'specs\/docs\/architecture\/internal', which is not public/,
    );
  });

  it("generates a free ID and a draft composition spec for a new unit", () => {
    const root = platform();
    const ids = ["t", "9", "b", "6", "a", "b", "c", "d"].map(
      (char) => "abcdefghijklmnopqrstuvwxyz0123456789".indexOf(char) / 36,
    );
    assert.equal(
      newSpecId(root, () => ids.shift()!),
      "abcd",
    );
    write(
      root,
      "specs/canonical/services/billing/index.md",
      compositionSpecSource("service", "billing", "abcd", ["services/billing/src/service.ts"]),
    );
    write(root, "services/billing/src/service.ts", "export {};\n");
    assert.doesNotThrow(() => validateSpecs(root));
  });
});

describe("spec changes", () => {
  it("SC-sx2f, SC-sx2g: fails when an implementation file changed without its spec", () => {
    const { packageSpecs } = packaged();
    const root = customer(packageSpecs);
    const result = evaluateChanges(root, ["services/billing/src/service.ts"]);
    assert.equal(result.passed, false);
    assert.deepEqual(result.unchangedSpecs, [
      {
        spec: "specs/canonical/services/billing/index.md",
        files: ["services/billing/src/service.ts"],
      },
    ]);
    assert.equal(
      evaluateChanges(root, ["services/billing/src/service.ts"], { allowUnchanged: true }).passed,
      true,
    );
    assert.equal(
      evaluateChanges(root, [
        "services/billing/src/service.ts",
        "specs/canonical/services/billing/index.md",
      ]).passed,
      true,
    );
  });

  it("fails for a new service without a composition spec, even with --allow-unchanged", () => {
    const { packageSpecs } = packaged();
    const root = customer(packageSpecs);
    write(root, "services/crm/src/service.ts", "export {};\n");
    const result = evaluateChanges(root, ["services/crm/src/service.ts"], { allowUnchanged: true });
    assert.equal(result.passed, false);
    assert.deepEqual(result.missingCompositionSpecs, [
      "services/crm needs specs/canonical/services/crm/index.md",
    ]);
  });

  it("reads staged changes from git", () => {
    const { packageSpecs } = packaged();
    const root = customer(packageSpecs);
    const git = (...args: string[]) =>
      execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args], {
        cwd: root,
        stdio: "ignore",
      });
    git("init", "--quiet");
    git("add", ".");
    git("commit", "--quiet", "-m", "initial");
    writeFileSync(join(root, "services/billing/src/service.ts"), "export const changed = 1;\n");
    git("add", "services/billing/src/service.ts");
    assert.equal(checkSpecChanges(root, { staged: true }).passed, false);
    git("commit", "--quiet", "-m", "change");
    assert.equal(checkSpecChanges(root, { base: "HEAD~1" }).passed, false);
    assert.equal(checkSpecChanges(root, { staged: true }).passed, true);
  });

  it("SC-sx2i: requires the composition spec in the staged snapshot, not only in the working tree", () => {
    const { packageSpecs } = packaged();
    const root = customer(packageSpecs);
    const git = (...args: string[]) =>
      execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args], {
        cwd: root,
        stdio: "ignore",
      });
    git("init", "--quiet");
    git("add", ".");
    git("commit", "--quiet", "-m", "initial");
    write(root, "services/crm/src/service.ts", "export {};\n");
    write(
      root,
      "specs/canonical/services/crm/index.md",
      compositionSpecSource("service", "crm", "crm0", []),
    );
    git("add", "services/crm/src/service.ts");
    const staged = checkSpecChanges(root, { staged: true });
    assert.deepEqual(staged.missingCompositionSpecs, [
      "services/crm needs specs/canonical/services/crm/index.md",
    ]);
    git("add", "specs/canonical/services/crm/index.md");
    assert.equal(checkSpecChanges(root, { staged: true }).passed, true);
    git("commit", "--quiet", "-m", "crm");
    assert.equal(checkSpecChanges(root, { base: "HEAD~1" }).passed, true);
  });
});

describe("delivered platform specs", () => {
  it("SC-sx2h: drops links to documents that are not delivered", () => {
    const content = [
      "---",
      "related:",
      '  - "[[specs/docs/internal]]"',
      "related_adrs:",
      '  - "[[specs/docs/public]]"',
      "---",
      "",
      "See [[specs/docs/internal|the internals]], [[specs/docs/internal]] and [[specs/docs/public]].",
      "`[[specs/docs/internal]]` stays as code.",
      "",
    ].join("\n");
    const result = dropUndeliveredLinks(content, (target) => target === "specs/docs/public.md");
    assert.equal(
      result,
      [
        "---",
        "related_adrs:",
        '  - "[[specs/docs/public]]"',
        "---",
        "",
        "See the internals, internal and [[specs/docs/public]].",
        "`[[specs/docs/internal]]` stays as code.",
        "",
      ].join("\n"),
    );
  });

  it("the framework specs resolve every link after packaging and sync", () => {
    const repositoryRoot = join(dirname(fileURLToPath(import.meta.url)), "../../../..");
    const packageSpecs = join(temporary("zaytra-real-package-"), "specs");
    packagePlatformSpecs(repositoryRoot, packageSpecs);
    const root = temporary("zaytra-real-customer-");
    syncSpecs(root, packageSpecs);
    const summary = validateSpecs(root, {
      checkManaged: () => assertManagedSpecs(root, packageSpecs, "local"),
    });
    assert.ok(summary.systemSpecs > 100);
  });
});
