import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { sbom } from "./sbom.mjs";

test("SC-rl06 checks installed dependencies in an isolated project and removes temporary files", () => {
  const bill = JSON.stringify({ bomFormat: "CycloneDX", components: [{ name: "zaytra" }] });
  const calls = [];
  const sources = ["/pack/zaytra.tgz", "/pack/zaytra-cli.tgz"];
  const output = sbom(sources, {
    execute(command, args, { cwd }) {
      assert.equal(command, "npm");
      calls.push({ args, cwd });
      assert.equal(JSON.parse(readFileSync(join(cwd, "package.json"))).private, true);
      return args[0] === "sbom" ? bill : "";
    },
  });
  assert.equal(output, bill);
  const [install, generate] = calls;
  assert.deepEqual(install.args.slice(0, 3), ["install", ...sources]);
  for (const flag of [
    "--ignore-scripts",
    "--package-lock",
    "--no-package-lock-only",
    "--engine-strict",
  ]) {
    assert.ok(install.args.includes(flag));
  }
  assert.deepEqual(generate.args, ["sbom", "--no-package-lock-only", "--sbom-format", "cyclonedx"]);
  assert.equal(install.cwd, generate.cwd);
  assert.equal(existsSync(install.cwd), false);
});

test("SC-rl06 rejects resolution errors, invalid peers and incomplete CycloneDX output", () => {
  for (const failure of ["install", "sbom", "empty"]) {
    let dir;
    assert.throws(
      () =>
        sbom(["zaytra@0.1.0"], {
          execute(_, [command], { cwd }) {
            dir = cwd;
            if (command === failure) throw new Error(failure);
            return "{}";
          },
        }),
      failure === "empty" ? /CycloneDX/ : new RegExp(failure),
    );
    assert.equal(existsSync(dir), false);
  }
});

test("SC-rl06 validates all supported Node.js majors, including those outside the build host", () => {
  function verify(range) {
    return sbom(["/pack/zaytra.tgz"], {
      candidate: "zaytra",
      execute(_, [command], { cwd }) {
        if (command === "install") {
          const packages = {
            "": {},
            "node_modules/zaytra": { engines: { node: range } },
            "node_modules/zaytra/node_modules/extract-files": {
              version: "14.0.0",
              engines: { node: "^22.13.0 || ^24.0.0 || >=26.0.0" },
            },
            "node_modules/optional-binary": { optional: true, engines: { node: "^20.9.0" } },
          };
          writeFileSync(join(cwd, "package-lock.json"), JSON.stringify({ packages }));
          return "";
        }
        return JSON.stringify({ bomFormat: "CycloneDX", components: [{ name: "zaytra" }] });
      },
    });
  }
  assert.throws(() => verify(undefined), /Missing Node.js engine range/);
  assert.throws(() => verify("^22.23.5 || >=24.11.0"), /extract-files@14.0.0 requires/);
  assert.doesNotThrow(() => verify("^22.23.5 || ^24.11.0 || >=26.0.0"));
});
