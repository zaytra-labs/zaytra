import { expect, it } from "@jest/globals";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import ts from "typescript";

const root = resolve("src");
function dependencies(file: string) {
  const source = readFileSync(join(root, file), "utf8");
  return ts.preProcessFile(source, true, true).importedFiles.map(({ fileName }) => {
    if (fileName.startsWith("@src/")) {
      return fileName.slice(5);
    }
    return fileName.startsWith(".")
      ? relative(root, resolve(root, dirname(file), fileName))
      : fileName;
  });
}

// Cover re-exports, aliases and literal dynamic imports as well as static imports.
it("keeps decisions independent of storage, transport and workflow execution", () => {
  const violations: string[] = [];
  for (const scope of ["authorization", "casbin", "repositories"]) {
    for (const entry of readdirSync(join(root, scope), { recursive: true, encoding: "utf8" })) {
      if (!entry.endsWith(".ts")) {
        continue;
      }
      const file = join(scope, entry);
      for (const dependency of dependencies(file)) {
        const forbidden =
          scope === "repositories"
            ? /^(kernel|workflows|resolvers|api)\//
            : /^(repositories|infrastructure|kernel|workflows|resolvers|api|loaders|auth|events|drizzle-orm|pg)(\/|$)/;
        if (forbidden.test(dependency)) {
          violations.push(file + " -> " + dependency);
        }
      }
    }
  }
  expect(violations).toEqual([]);
});

it("keeps organization transactions and audit assembly free of external delivery and recovery", () => {
  for (const module of [
    "organizationUpdateTransaction",
    "organizationUpdateAudit",
    "organizationUpdateOutcome",
    "organizationUpdatePlanner",
  ]) {
    const imports = dependencies("workflows/organization-update/" + module + ".ts");
    expect(
      imports.filter((path) =>
        /LogoAttachments|OrganizationUpdateRecovery|OrganizationUpdateWorkflow|^kernel\/|^@dbos-inc\/|^@zaytra\/broker-contracts/.test(
          path,
        ),
      ),
    ).toEqual([]);
  }
});
