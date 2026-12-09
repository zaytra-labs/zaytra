import chalk from "chalk";
import { runGateway } from "../scripts/gateway.js";

export async function gatewayCommand() {
  console.log(chalk.cyan("\n🌐 GraphQL Gateway\n"));
  await runGateway();
}
