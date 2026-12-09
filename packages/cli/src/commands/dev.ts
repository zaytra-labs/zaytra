import chalk from "chalk";
import { runDev } from "../scripts/dev.js";

interface DevOptions {
  service?: string;
  runtime?: string;
}

export async function devCommand(options: DevOptions) {
  console.log(chalk.cyan("\n🚀 Zaytra Dev\n"));

  const runtime = options.runtime ?? options.service;
  if (runtime) {
    console.log(chalk.gray(`Starting ${runtime} runtime...\n`));
  } else {
    console.log(chalk.gray("Starting orchestrator (all services)...\n"));
    console.log(chalk.gray("Services will be available at:"));
    console.log(chalk.gray("  • Apps API:      http://localhost:10001/graphql"));
    console.log(chalk.gray("  • Metrics:       http://localhost:3030/metrics\n"));
  }

  await runDev(runtime);
}
