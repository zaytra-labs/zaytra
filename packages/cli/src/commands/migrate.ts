import chalk from "chalk";
import { runMigrations } from "../scripts/migrate.js";

interface MigrateOptions {
  service?: string;
  app?: string;
}

export async function migrateCommand(options: MigrateOptions) {
  console.log(chalk.cyan("\n🗄️  Database Migrations\n"));

  if (options.service && options.app) {
    console.error(chalk.red("Choose either --service or --app"));
    process.exitCode = 1;
    return;
  }

  const service = options.service ? { kind: "service" as const, name: options.service } : undefined;
  const target = options.app ? { kind: "app" as const, name: options.app } : service;
  if (!(await runMigrations(target))) {
    process.exitCode = 1;
  }
}
