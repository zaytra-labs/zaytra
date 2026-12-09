import { execa } from "execa";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { getProject } from "../project.js";
import { discoverProjectUnits } from "../project-units.js";
import { generateService } from "../service-generation/generate.js";

/** Unit tests only. E2E remains a separate explicit command. */
export async function testCommand(options: { service?: string[] }): Promise<void> {
  const project = getProject();
  const units = discoverProjectUnits(project).filter((unit) => unit.kind === "service");
  for (const name of options.service ?? []) {
    if (!units.some((unit) => unit.name === name)) {
      throw new Error(`Unknown service: ${name}`);
    }
  }
  for (const unit of units.filter(
    (unit) => !options.service || options.service.includes(unit.name),
  )) {
    generateService(unit, project);
    const { generateServiceGraphql } = await import("../scripts/codegen.js");
    await generateServiceGraphql(unit, project);
    const file = join(unit.path, "package.json");
    const manifest = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
    if (!manifest.scripts?.test) {
      console.log(`${unit.name}: no test script`);
      continue;
    }
    await execa("yarn", ["test"], { cwd: unit.path, stdio: "inherit" });
  }
}
