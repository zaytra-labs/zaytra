import { generateProjectServices } from "../service-generation/generate.js";
import chalk from "chalk";
import { runE2eCodegen, runE2eTests, type E2eTestOptions } from "../scripts/e2e.js";

export async function e2eTestCommand(paths: string[], options: E2eTestOptions) {
  console.log(chalk.cyan("\n🎭 E2E Tests\n"));
  generateProjectServices();
  await runE2eTests(paths, options);
}

export async function e2eCodegenCommand() {
  console.log(chalk.cyan("\n🔧 E2E GraphQL Codegen\n"));
  await runE2eCodegen();
}
