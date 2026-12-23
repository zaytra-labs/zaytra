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
import { recordResults } from "./statuses.js";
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
    ...(options.status === undefined ? [] : [`status: ${options.status}`]),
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

  it("SC-sx2j: a fresh clone validates after its first sync", () => {
    const { packageSpecs } = packaged();
    const root = customer(packageSpecs);
    // `specs/system/` is ignored by git, so a clone does not have it.
    rmSync(join(root, "specs/system"), { recursive: true });
    const validate = () =>
      validateSpecs(root, { checkManaged: () => assertManagedSpecs(root, packageSpecs, "1.0.0") });
    assert.throws(validate);
    syncSpecs(root, packageSpecs);
    assert.equal(validate().systemSpecs, 2);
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

  it("does not require project tests for a verified platform scenario", () => {
    const source = platform();
    write(
      source,
      "specs/canonical/shared/tenant-isolation.md",
      spec({
        id: "t9b6",
        title: "Isolation",
        status: "verified",
        requirements: rule("BR-ti01", "SC-ti01"),
      }),
    );
    const directory = join(temporary("zaytra-verified-package-"), "specs");
    packagePlatformSpecs(source, directory);
    assert.equal(validateSpecs(customer(directory)).systemSpecs, 2);
  });

  it("SC-sx2m: verification is independent of project and platform includes", () => {
    const { packageSpecs } = packaged();
    const root = customer(packageSpecs);
    write(
      root,
      "specs/canonical/shared/local.md",
      spec({
        id: "lc01",
        title: "Local",
        status: "failed",
        requirements: rule("BR-lc01", "SC-lc01"),
      }),
    );
    write(
      root,
      "specs/canonical/services/billing/index.md",
      spec({
        id: "bill",
        title: "Billing",
        type: "service",
        status: "verified",
        includes: [
          ["zaytra:t9b6", "specs/system/canonical/shared/tenant-isolation"],
          ["lc01", "specs/canonical/shared/local"],
        ],
        requirements: rule("BR-bi01", "SC-bi01"),
      }),
    );
    write(root, "services/billing/src/billing.test.ts", 'it("SC-bi01", () => assert.ok(true));');
    assert.equal(validateSpecs(root).specs, 2);
    assert.match(composeSpec(root, "bill", loadCanonicalSpecs(root)), /SC-lc01/);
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

  it("SC-sx2n: only a verified status requires test links", () => {
    const root = platform();
    const path = "specs/canonical/shared/tenant-isolation.md";
    for (const status of [undefined, "failed", "degraded", "retired"]) {
      const content = spec({
        id: "t9b6",
        title: "Isolation",
        status,
        requirements: rule("BR-ti01", "SC-ti01"),
      });
      write(root, path, content);
      assert.doesNotThrow(() => validateSpecs(root));
      assert.equal(readFileSync(join(root, path), "utf8"), content);
    }
    for (const status of ["draft", "accepted", "unknown", "null", ""]) {
      write(root, path, spec({ id: "t9b6", title: "Isolation", status }));
      assert.throws(() => validateSpecs(root), /invalid canonical specification status/);
      assert.doesNotThrow(() => validateSpecs(root, { structureOnly: true }));
    }
  });

  it("SC-sx2o: each verified scenario needs a distinct exact link in a test declaration", () => {
    const root = platform();
    write(
      root,
      "specs/canonical/shared/tenant-isolation.md",
      spec({
        id: "t9b6",
        title: "Isolation",
        status: "verified",
        requirements: rule("BR-ti01", "SC-ti01") + rule("BR-ti02", "SC-ti02"),
      }),
    );
    const missing = (id: string) =>
      assert.throws(
        () => validateSpecs(root),
        new RegExp(`verified scenario ${id} has no test link`),
      );
    missing("SC-ti01");
    assert.doesNotThrow(() => validateSpecs(root, { structureOnly: true }));
    write(
      root,
      "apps/crm/src/crm.test.ts",
      [
        "// SC-ti01",
        'test.skip("SC-ti01", () => {});',
        'test.describe.skip("group", () => { test("SC-ti01", () => {}); });',
        'it("SC-ti01", { skip: true }, () => {});',
        'test("SC-ti01", { todo: "later" }, () => {});',
        'test("SC-ti011 zaytra:SC-ti01", () => {});',
        'it("other", () => console.log("SC-ti01"));',
      ].join("\n"),
    );
    missing("SC-ti01");
    assert.doesNotThrow(() => validateSpecs(root, { structureOnly: true }));
    write(
      root,
      "apps/crm/src/crm.test.ts",
      'it.each([1])("SC-ti01: example", value => assert.equal(value, 1));',
    );
    missing("SC-ti02");
    const example =
      'test("isolation", { tag: "@SC-ti02" }, async () => { expect(true).toBe(true); });';
    for (const path of ["e2e/archive/old.spec.ts", "e2e/dist/old.spec.ts", "e2e/old.e2e.ts"]) {
      write(root, path, example);
    }
    missing("SC-ti02");
    write(root, "e2e/billing/isolation.spec.ts", example);
    assert.doesNotThrow(() => validateSpecs(root));
  });

  it("SC-sx2q: only active Node.js context subtests supply links", () => {
    const root = platform();
    const testPath = "services/iam/src/subtests.test.ts";
    write(
      root,
      testPath,
      [
        'import { test } from "node:test";',
        'test("outer", async (t) => {',
        '  await t.test("SC-ti01", () => {});',
        '  await t.test("SC-ti02", { skip: true } as const, () => { throw Error("skipped"); });',
        "});",
      ].join("\n"),
    );
    const output = execFileSync(
      process.execPath,
      ["--import", import.meta.resolve("tsx"), "--test", "--test-reporter=tap", testPath],
      // Run the fixture as an independent test process.
      {
        cwd: root,
        encoding: "utf8",
        env: {
          ...process.env,
          NODE_TEST_CONTEXT: undefined,
          NODE_OPTIONS: undefined,
          ZAYTRA_TEST_RESULTS: undefined,
        },
      },
    );
    assert.match(output, /ok 1 - SC-ti01\s*$/m);
    assert.match(output, /ok 2 - SC-ti02 # SKIP/);
    for (const id of ["SC-ti01", "SC-ti02"]) {
      write(
        root,
        "specs/canonical/shared/tenant-isolation.md",
        spec({
          id: "t9b6",
          title: "Isolation",
          status: "verified",
          requirements: rule("BR-ti01", id),
        }),
      );
      if (id === "SC-ti01") {
        assert.doesNotThrow(() => validateSpecs(root));
      } else {
        assert.throws(() => validateSpecs(root), /verified scenario SC-ti02 has no test link/);
      }
    }
  });

  describe("links in nested declarations and template literals", () => {
    const inner = 'test("SC-ti01", async () => {});';
    const cases: [string, string, boolean][] = [
      ["anonymous skipped group", `test.describe.skip(() => { ${inner} });`, false],
      ["anonymous fixme group", `test.describe.fixme(() => { ${inner} });`, false],
      ["Node skipped group", `describe("group", { skip: true }, () => { ${inner} });`, false],
      ["Node todo group", `suite("group", { todo: "later" }, () => { ${inner} });`, false],
      ["skipped parent test", `test.skip("outer", async () => { ${inner} });`, false],
      [
        "Playwright skip annotation",
        'test("SC-ti01", { annotation: { type: "skip" } }, async () => {});',
        false,
      ],
      [
        "Playwright group annotations",
        `test.describe("group", { annotation: [{ type: "issue" }, { type: "fixme" }] }, () => { ${inner} });`,
        false,
      ],
      [
        "Node context with conditional parent",
        'test("outer", { skip: !process.env.DB }, async (t) => { await t.test("SC-ti01", () => {}); });',
        true,
      ],
      [
        "named context and nested contexts",
        'test("outer", { skip: false }, async (ctx) => { await ctx.test("middle", async (child) => { await child.test("SC-ti01", () => {}); }); });',
        true,
      ],
      [
        "context under disabled parent",
        'test("outer", {skip: true}, async (t) => { await t.test("SC-ti01", () => {}); });',
        false,
      ],
      [
        "unrelated test method",
        'test("outer", async (t) => { other.test("SC-ti01", () => {}); });',
        false,
      ],
      ["unbound context", 't.test("SC-ti01", () => {});', false],
      [
        "wrapped Node active title",
        'test(("SC-ti01" as const), ({ skip: false } as const), () => {});',
        true,
      ],
      [
        "wrapped Node options with assertion",
        'test("SC-ti01", <Options>({ skip: (true as const) }), () => {});',
        false,
      ],
      ["Node options as const", 'test("SC-ti01", { skip: true } as const, () => {});', false],
      [
        "wrapped Node group options",
        `describe("group", ({ todo: ("later" as const) } satisfies Options), () => { ${inner} });`,
        false,
      ],
      [
        "wrapped Playwright annotation",
        'test("SC-ti01", { annotation: [{ type: "skip" as const } as const] as const } as const, () => {});',
        false,
      ],
      [
        "wrapped active metadata",
        'test("works", ({ tag: ("@SC-ti01" as const) } as const)!, () => {});',
        true,
      ],
      [
        "skip before declaration",
        `test.describe("group", () => { test.skip(true, "disabled"); ${inner} });`,
        false,
      ],
      [
        "skip after declaration",
        `test.describe("group", () => { ${inner} test.skip(true); });`,
        false,
      ],
      ["file modifier", `test.describe(() => { ${inner} }); test.fixme(true as const);`, false],
      [
        "nested group with disabled ancestor",
        `test.describe(() => { test.describe(() => { ${inner} }); test.skip(); });`,
        false,
      ],
      [
        "unrelated sibling group",
        `test.describe(() => { test.skip(true); }); test.describe(() => { ${inner} });`,
        true,
      ],
      [
        "active sibling test",
        `test.describe(() => { test.skip("disabled", () => {}); test.skip(false); ${inner} });`,
        true,
      ],
      ["test-local skip", 'test("SC-ti01", async () => { test.skip(true); });', false],
      [
        "test-local skip does not affect siblings",
        `test("disabled", () => { test.skip(true); }); ${inner}`,
        true,
      ],
      ["active nested test", `test("outer", async () => { ${inner} });`, true],
      [
        "active group with unrelated annotation",
        `test.describe("group", { annotation: { type: "issue", description: "skip" } }, () => { ${inner} });`,
        true,
      ],
      ["interpolated suffix", "test(`SC-ti01${suffix}`, () => {});", false],
      ["interpolated prefix", "test(`${prefix}SC-ti01`, () => {});", false],
      ["interpolation on both sides", "test(`${prefix}SC-ti01${suffix}`, () => {});", false],
      ["interpolated metadata", 'test("other", { tag: `@SC-ti01${suffix}` }, () => {});', false],
      ["separated title ID", "test(`${prefix} SC-ti01: ${suffix}`, () => {});", true],
    ];
    for (const [label, source, linked] of cases) {
      it(`SC-sx2p: ${label}`, () => {
        const root = platform();
        write(
          root,
          "specs/canonical/shared/tenant-isolation.md",
          spec({
            id: "t9b6",
            title: "Isolation",
            status: "verified",
            requirements: rule("BR-ti01", "SC-ti01"),
          }),
        );
        write(root, "services/iam/src/example.test.ts", source);
        if (linked) {
          assert.doesNotThrow(() => validateSpecs(root));
        } else {
          assert.throws(() => validateSpecs(root), /verified scenario SC-ti01 has no test link/);
        }
      });
    }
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

  it("generates a free ID and a composition spec without a status for a new unit", () => {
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
        id: "t9b6",
        files: ["services/billing/src/service.ts"],
      },
    ]);
    const file = "services/billing/src/service.ts";
    const recorded = { files: [file], unchanged: new Map([["t9b6", "only comments"]]) };
    const silent = { files: [file], unchanged: new Map<string, string>() };
    assert.deepEqual(evaluateChanges(root, [file], [recorded]).recordedSpecs, [
      { spec: "specs/canonical/services/billing/index.md", reason: "only comments" },
    ]);
    // Commits are newest first: a reason covers its commit and the earlier ones.
    assert.equal(evaluateChanges(root, [file], [recorded, silent]).passed, true);
    assert.equal(evaluateChanges(root, [file], [silent, recorded]).passed, false);
    assert.equal(
      evaluateChanges(root, [
        "services/billing/src/service.ts",
        "specs/canonical/services/billing/index.md",
      ]).passed,
      true,
    );
  });

  it("fails for a new service without a composition spec, even with a recorded reason", () => {
    const { packageSpecs } = packaged();
    const root = customer(packageSpecs);
    write(root, "services/crm/src/service.ts", "export {};\n");
    const file = "services/crm/src/service.ts";
    const result = evaluateChanges(
      root,
      [file],
      [{ files: [file], unchanged: new Map([["t9b6", "only comments"]]) }],
    );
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
    const message = join(root, "message.txt");
    const staged = (text: string) => {
      writeFileSync(message, text);
      return checkSpecChanges(root, { staged: true, message }).passed;
    };
    assert.equal(staged("Change\n\nSpec-Unchanged: t9b6\n"), false);
    assert.equal(staged("Change\n\nSpec-Unchanged: t9b6 - <why it stays correct>\n"), false);
    assert.equal(staged("Change\n\nSpec-Unchanged: t9b6 - a constant\nX: y\n# note\n"), true);
    git("commit", "--quiet", "-m", "change");
    assert.equal(checkSpecChanges(root, { base: "HEAD~1" }).passed, false);
    assert.equal(checkSpecChanges(root, { staged: true }).passed, true);
  });

  it("SC-sx2s: a reason covers its commit and the earlier ones, not a later change", () => {
    const { packageSpecs } = packaged();
    const root = customer(packageSpecs);
    const git = (...args: string[]) =>
      execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args], {
        cwd: root,
        stdio: "ignore",
      });
    const change = (value: number, ...message: string[]) => {
      writeFileSync(join(root, "services/billing/src/service.ts"), `export const v = ${value};\n`);
      git("commit", "--quiet", "-a", ...message);
    };
    const passed = () => checkSpecChanges(root, { base: "initial" }).passed;
    const reason = "Spec-Unchanged: t9b6 - only a constant";
    git("init", "--quiet");
    git("add", ".");
    git("commit", "--quiet", "-m", "initial");
    git("tag", "initial");
    change(1, "-m", "first", "-m", reason);
    assert.equal(passed(), true);
    change(2, "-m", "second");
    assert.equal(passed(), false);
    git("commit", "--quiet", "--allow-empty", "-m", "record", "-m", reason);
    assert.equal(passed(), true);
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

describe("statuses from test results", () => {
  const path = (name: string) => `specs/canonical/shared/${name}.md`;

  /** A repository with three specs, one test per scenario and a commit. */
  function repository(statuses: Record<string, string | undefined> = {}) {
    const root = temporary("spec-statuses-");
    for (const [name, id] of [
      ["first", "aa01"],
      ["second", "aa02"],
      ["third", "aa03"],
    ] as const) {
      const requirements = rule(`BR-${id}`, `SC-${id}`);
      write(root, path(name), spec({ id, title: name, status: statuses[name], requirements }));
    }
    write(
      root,
      "packages/x/all.test.ts",
      ["aa01", "aa02", "aa03"].map((id) => `test("SC-${id}", () => { check(); });`).join("\n"),
    );
    const git = (...args: string[]) =>
      execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args], {
        cwd: root,
        stdio: "ignore",
      });
    git("init", "--quiet");
    git("add", ".");
    git("commit", "--quiet", "-m", "initial");
    return { root, git, status: (name: string) => statusOf(root, path(name)) };
  }
  const statusOf = (root: string, file: string) =>
    /^status: (.*)$/m.exec(readFileSync(join(root, file), "utf8"))?.[1];

  /** A directory with a Jest report of the given test results by scenario ID. */
  function results(tests: Record<string, string>): string {
    const directory = temporary("spec-results-");
    write(
      directory,
      "jest.json",
      JSON.stringify({
        testResults: [
          {
            name: "packages/x/all.test.ts",
            status: "passed",
            assertionResults: Object.entries(tests).map(([title, status]) => ({ title, status })),
          },
        ],
      }),
    );
    return directory;
  }

  it("SC-sx2t: records a pass, a regression and nothing for a skipped test", () => {
    const { root, status } = repository({ second: "verified" });
    const run = results({ "SC-aa01": "passed", "SC-aa02 again": "failed", "SC-aa03": "pending" });
    assert.equal(recordResults(root, run).length, 2);
    assert.deepEqual(["first", "second", "third"].map(status), ["verified", "degraded", undefined]);
    assert.deepEqual(recordResults(root, run), []);
  });

  it("SC-sx2t: accepts the full names emitted by the CI reporters", () => {
    const { root, status } = repository();
    const directory = temporary("spec-results-");
    const assertionResults = [{ fullName: "group > SC-aa01 passes", status: "passed" }];
    write(
      directory,
      "report.json",
      JSON.stringify({
        testResults: [{ name: "packages/x/all.test.ts", status: "passed", assertionResults }],
      }),
    );
    recordResults(root, directory);
    assert.equal(status("first"), "verified");
  });

  it("fails the scenarios of a test file that did not load", () => {
    const { root, status } = repository();
    const directory = temporary("spec-results-");
    const file = { name: "packages/x/all.test.ts", status: "failed", assertionResults: [] };
    write(directory, "jest.json", JSON.stringify({ testResults: [file] }));
    recordResults(root, directory);
    assert.equal(status("first"), "failed");
    assert.throws(() => recordResults(root, temporary("spec-results-")), /no test results/);
  });

  it("SC-sx2v: an incomplete run records failures and verifies nothing", () => {
    const { root, status } = repository();
    const run = results({ "SC-aa01": "passed", "SC-aa02": "failed" });
    write(run, "incomplete.json", '{"incomplete":true}');
    recordResults(root, run);
    assert.deepEqual(["first", "second"].map(status), [undefined, "failed"]);
  });

  it("SC-sx2u: accepts a changed status only with the results that lead to it", () => {
    const { root, git } = repository({ second: "verified" });
    const edit = (name: string, change: (content: string) => string) => {
      const file = join(root, path(name));
      writeFileSync(file, change(readFileSync(file, "utf8")));
      git("add", ".");
    };
    const check = (directory?: string) =>
      checkSpecChanges(root, { staged: true, results: directory }).unconfirmedStatuses;
    edit("first", (content) => content.replace("title: first", "title: first\nstatus: verified"));
    assert.deepEqual(check(), [{ spec: path("first"), status: "verified" }]);
    const ci = () =>
      checkSpecChanges(root, { staged: true, structureOnly: true, results: join(root, "absent") });
    assert.ok(ci().passed);
    edit("third", (content) => content.replace("title: third", "title: third\nstatus: failed"));
    edit("second", (content) => content.replace("status: verified", "status: degraded"));
    assert.ok(ci().passed);
    edit("second", (content) => content.replace("status: degraded", "status: verified"));
    edit("third", (content) => content.replace("status: failed\n", ""));
    assert.equal(check(results({ "SC-aa01": "failed" })).length, 1);
    assert.deepEqual(check(results({ "SC-aa01": "passed" })), []);
    edit("first", (content) => content.replace("status: verified", "status: retired"));
    edit("second", (content) => content.replace("status: verified\n", ""));
    assert.deepEqual(check(), []);
  });

  it("keeps the status of a moved spec", () => {
    const { root, git } = repository({ first: "verified" });
    git("mv", path("first"), path("moved"));
    assert.deepEqual(checkSpecChanges(root, { staged: true }).unconfirmedStatuses, []);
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
