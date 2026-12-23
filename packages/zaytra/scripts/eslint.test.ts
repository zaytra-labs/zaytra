import assert from "node:assert/strict";
import { it } from "node:test";
import { ESLint } from "eslint";
import config from "../src/eslint.js";

it("SC-pj7f: the project lint rejects a provider parameter without @Inject", async () => {
  const eslint = new ESLint({ overrideConfigFile: true, overrideConfig: config });
  const lint = async (parameter: string) => {
    const [result] = await eslint.lintText(
      `@Injectable()\nexport class Reports {\n  constructor(${parameter}) {}\n}\n`,
      { filePath: "services/reports/src/Reports.ts" },
    );
    return result!.messages.map(({ ruleId, severity, line }) => ({ ruleId, severity, line }));
  };
  assert.deepEqual(await lint("private readonly repository: ReportRepository"), [
    { ruleId: "zaytra/explicit-inject", severity: 2, line: 3 },
  ]);
  assert.deepEqual(
    await lint("@Inject(ReportRepository) private readonly repository: ReportRepository"),
    [],
  );
});
