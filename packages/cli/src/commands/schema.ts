import chalk from "chalk";
import { buildSchemas } from "../scripts/schema.js";

interface SchemaOptions {
  config?: string;
}

export async function schemaBuildCommand(options: SchemaOptions) {
  console.log(chalk.cyan("\n🔨 Schema Build\n"));
  await buildSchemas(options);
}
