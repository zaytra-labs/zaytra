import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { it } from "node:test";
import { buildSchema, parse, validate } from "graphql";
import { loadRuntimeCoverageReport, matchIgnoreReason } from "./index.js";

const project = fileURLToPath(new URL("../../../../", import.meta.url));
const cli = join(project, "packages/cli/src/cli.ts");
const playwright = join(project, "node_modules/@playwright/test/cli.js");
const reporter = join(project, "e2e/fixtures/coverage-reporter.ts");
const fixture = join(project, "e2e/fixtures/testing.ts");

it(
  "SC-tc2k runs the CLI and the Playwright reporter together across files and topologies",
  { timeout: 120_000 },
  (t) => {
    const root = mkdtempSync(join(tmpdir(), "zaytra-evidence-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    function write(path: string, body: string) {
      const file = join(root, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, body);
    }
    function run(args: string[], status = 0, topology = "local") {
      const result = spawnSync(process.execPath, args, {
        cwd: root,
        env: {
          ...process.env,
          CONFIG_FILE: "zaytra.yml",
          ZAYTRA_PROJECT_ROOT: root,
          ZAYTRA_COVERAGE_REPORT: "",
          ZAYTRA_COVERAGE_FULL_RUN: "0",
          ZAYTRA_COVERAGE_TOPOLOGY: topology,
        },
        encoding: "utf8",
        timeout: 35000,
      });
      assert.equal(result.status, status, result.error?.message ?? result.stdout + result.stderr);
      // Node.js and loaders may write diagnostics to stderr even for valid JSON output.
      return args.includes("--json") ? result.stdout : result.stdout + result.stderr;
    }
    const command = (args: string[], status = 0) =>
      run(
        [
          "--import",
          import.meta.resolve("tsx"),
          "--conditions=zaytra-source",
          cli,
          "test",
          ...args,
        ],
        status,
      );
    write("packages/zaytra/package.json", "{}");
    write("zaytra.yml", "{}");
    const schema = "type Query { orders: [String!]!, count: Int }";
    const schemaPath = "services/sales/src/api/graphql-admin/schema/root.graphql";
    write(schemaPath, schema);
    for (const service of ["sales", "other"]) {
      write("services/" + service + "/src/runtime.ts", "export {};");
      write(
        "services/" + service + "/src/runtime-declaration.ts",
        "export const runtimeDeclaration={workflows:[]};",
      );
    }
    write(
      "services/other/src/api/graphql-admin/schema/root.graphql",
      "type Query { other: String }",
    );
    write(
      "e2e/tests/services/other/graphql/queries/other.spec.ts",
      'test("SC-bad1 unrelated",async()=>{});',
    );
    assert.match(command(["inventory", "--service", "missing"], 1), /Unknown service/);
    const inventory = JSON.parse(command(["inventory", "--service", "sales", "--json"]));
    assert.deepEqual(
      inventory.units.map((unit: { name: string }) => unit.name),
      ["sales"],
    );
    assert.equal(inventory.operations.length, 2);
    command(["scaffold", "Query.orders", "--with-query"]);
    const gql = readFileSync(join(root, "e2e/queries/sales/Orders.gql"), "utf8");
    assert.deepEqual(validate(buildSchema(schema), parse(gql)), []);
    const dir = "e2e/tests/services/sales/graphql/queries/";
    assert.match(readFileSync(join(root, dir + "orders.spec.ts"), "utf8"), /test\.fixme/);
    write(dir + "count.spec.ts", 'test("empty",async()=>{});');
    const empty = JSON.parse(
      command(
        ["check", "--service", "sales", "--min-graphql", "100", "--fail-on-dangling", "--json"],
        1,
      ),
    );
    assert.equal(empty.totals.linkedOperations.covered, 0);
    assert.deepEqual(
      empty.violations.map((v: { code: string }) => v.code),
      ["THRESHOLD"],
    );
    write(
      "playwright.config.cjs",
      "module.exports={workers:1,testDir:'./e2e/tests/services/sales',reporter:[['list'],[" +
        JSON.stringify(reporter) +
        "]]};",
    );
    for (const name of ["orders", "count"]) {
      write(
        dir + name + ".spec.ts",
        [
          "import {describeSurface,zaytraTest,recordGraphqlExecution,expect} from " +
            JSON.stringify(fixture) +
            ";",
          'describeSurface({service:"sales",surface:"Query.' + name + '"},()=>{',
          'zaytraTest({title:"' + name + '"},async ({})=>{',
          'recordGraphqlExecution({document:"query { ' + name + ' }",httpStatus:200});',
          "expect(true).toBe(true);});});",
        ].join("\n"),
      );
    }
    for (const name of ["orders", "count", "orders"]) {
      run([playwright, "test", "-c", "playwright.config.cjs", name + ".spec.ts"]);
    }
    const path = join(root, ".zaytra/test-coverage.json");
    const report = loadRuntimeCoverageReport(path)!;
    assert.deepEqual(
      report.tests.map((test) => test.file),
      [dir + "count.spec.ts", dir + "orders.spec.ts"],
    );
    assert.deepEqual(
      report.tests.map((test) => test.executions.length),
      [1, 1],
    );
    assert.equal(new Set(report.tests.map((test) => test.runId)).size, 2);
    const passed = JSON.parse(
      command(["check", "--service", "sales", "--min-graphql", "100", "--json"]),
    );
    assert.equal(passed.passed, true);
    assert.equal(passed.totals.passedOperations.covered, 2);
    write(
      "unit/results.json",
      JSON.stringify({
        testResults: [
          {
            name: "services/sales/src/unit.test.ts",
            status: "failed",
            assertionResults: [{ fullName: "unit failure", status: "failed" }],
          },
        ],
      }),
    );
    assert.match(command(["check", "--results", "unit"], 1), /unit failure/);
    assert.match(command(["coverage", "--results", "missing"], 1), /No executed unit tests/);
    assert.match(command(["check", "--static", "--results", "unit"], 1), /--static cannot/);
    for (const topology of ["monolith", "distributed"]) {
      run([playwright, "test", "-c", "playwright.config.cjs", "orders.spec.ts"], 0, topology);
      assert.equal(
        loadRuntimeCoverageReport(join(root, ".zaytra/test-coverage." + topology + ".json"))!
          .topology,
        topology,
      );
    }
    write(
      "admin/src/orders/page.tsx",
      "/** @e2e UI-tc01 — Display orders */\nexport default () => null;",
    );
    assert.match(command(["check", "--ui"], 1), /Stale coverage/);
    write(
      "e2e/tests/services/sales/browser/orders-list.spec.ts",
      "import {zaytraTest,expect} from " +
        JSON.stringify(fixture) +
        '; zaytraTest({ui:"UI-tc01",title:"show orders",aspect:"happy-path"},async ({})=>{expect(1).toBe(1)});',
    );
    run([playwright, "test", "-c", "playwright.config.cjs", "orders-list.spec.ts"]);
    const ui = JSON.parse(command(["coverage", "--ui", "--json"]));
    assert.equal(ui.items[0].id, "UI-tc01");
    assert.equal(ui.totals.ui.covered, 1);
    assert.match(command(["check", "--ui", "--min-ui", "80"]), /1\/1 passed/);
    assert.match(command(["check", "--ui", "--min-ui", "101"], 1), /Expected a percentage/);
    write(schemaPath, schema + "\n");
    assert.match(command(["check"], 1), /Stale coverage/);
    assert.match(
      command(["check", "--static", "--service", "sales", "--min-graphql", "100"]),
      /Static coverage check passed/,
    );
    assert.match(command(["check", "--static", "--topology", "local"], 1), /cannot be combined/);
    write("empty/.keep", "");
    assert.match(command(["coverage", "--report", "empty"], 1), /No runtime/);
    assert.equal(
      matchIgnoreReason(
        ["e2e/tests/v.1/migration/a.spec.ts"],
        [{ target: "e2e/tests/v.1/**", reason: "migration" }],
      ),
      "migration",
    );
  },
);

it(
  "SC-tc2r records expected errors, Ops and non-GraphQL outcomes through Playwright",
  { timeout: 45_000 },
  (t) => {
    const root = mkdtempSync(join(tmpdir(), "zaytra-fixtures-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    writeFileSync(
      join(root, "playwright.config.cjs"),
      "module.exports={workers:1,reporter:[['list'],[" + JSON.stringify(reporter) + "]]};",
    );
    const graphql = join(project, "e2e/fixtures/graphql.ts");
    writeFileSync(
      join(root, "transport.spec.ts"),
      [
        'import {createServer} from "node:http";',
        "import {parse} from " +
          JSON.stringify(fileURLToPath(import.meta.resolve("graphql"))) +
          ";",
        "import {zaytraTest,expect,httpRequest,recordScheduleExecution,recordWorkflowExecution,recordCapabilityExecution} from " +
          JSON.stringify(fixture) +
          ";",
        "import {graphqlResponse,opsGraphql} from " + JSON.stringify(graphql) + ";",
        'zaytraTest({title:"transport",schedule:"schedule:sales.clean"},async ({request})=>{',
        "const server = createServer((req,res)=>{",
        'res.setHeader("content-type","application/json");',
        'if(req.url==="/internal/ops/graphql") return res.end(JSON.stringify({data:{status:"ready"}}));',
        'if(req.url==="/graphql") return res.end(JSON.stringify({data:{a:{userErrors:[{code:"INVALID"}]}},errors:[{path:["b"],extensions:{code:"DENIED"}}]}));',
        'res.writeHead(404).end("{}"); });',
        'await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));',
        'try { const origin="http://127.0.0.1:"+server.address().port;',
        'const doc="mutation Other { unused } mutation Selected($skip:Boolean!){...Root ...on Mutation { b:cancel } ignored @skip(if:$skip)} fragment Root on Mutation { a:create { userErrors { code } } }";',
        'const reply=await graphqlResponse(request,origin,doc,{skip:true},{},{operationName:"Selected"});',
        'expect(reply.body.errors[0].extensions.code).toBe("DENIED");',
        'expect(await opsGraphql(request,origin,parse("query {status}"),{})).toEqual({status:"ready"});',
        'expect((await httpRequest(request,origin+"/items/42?x=1","/items/{id}")).status()).toBe(404);',
        'await expect(httpRequest(request,origin+"/wrong","/items/{id}")).rejects.toThrow(/template/);',
        'recordScheduleExecution({schedule:"schedule:sales.clean",ok:true});',
        'recordWorkflowExecution({workflow:"sales.update",ok:false,errorCode:"REJECTED"});',
        'recordCapabilityExecution({app:"mail",capability:"notifications",operation:"deliver",ok:true});',
        "} finally {server.closeAllConnections();server.close();}});",
      ].join("\n"),
    );
    const result = spawnSync(
      process.execPath,
      [playwright, "test", "-c", "playwright.config.cjs"],
      {
        cwd: root,
        encoding: "utf8",
        timeout: 35000,
        env: {
          ...process.env,
          ZAYTRA_PROJECT_ROOT: root,
          ZAYTRA_COVERAGE_REPORT: "",
          ZAYTRA_COVERAGE_TOPOLOGY: "local",
          ZAYTRA_COVERAGE_MODE: "recovery",
        },
      },
    );
    assert.equal(result.status, 0, result.error?.message ?? result.stdout + result.stderr);
    const report = loadRuntimeCoverageReport(join(root, ".zaytra/test-coverage.json"))!;
    const test = report.tests[0]!;
    assert.equal(test.mode, "recovery");
    assert.deepEqual(test.surfaces, ["schedule:sales.clean"]);
    assert.deepEqual(
      test.executions.map((event) => event.operation),
      [
        "Mutation.create",
        "Mutation.cancel",
        "ops:Query.status",
        "GET /items/{id}",
        "schedule:sales.clean",
        "sales.update",
        "app:mail:notifications.deliver",
      ],
    );
    assert.deepEqual(test.executions[0]?.userErrorCodes, ["INVALID"]);
    assert.equal(test.executions[0]?.errorCodes, undefined);
    assert.deepEqual(test.executions[1]?.errorCodes, ["DENIED"]);
    assert.equal(test.executions[2]?.kind, "graphql:ops");
    assert.equal(test.executions[3]?.httpStatus, 404);
    assert.equal(test.executions[5]?.status, "error");
  },
);
