import chalk from "chalk";
import { relative } from "node:path";
import {
  PACKAGE_MANAGERS,
  PROJECT_TEMPLATES,
  createProject,
  type PackageManager,
  type ProjectTemplate,
} from "../scaffold/create.js";

interface CreateCommandOptions {
  template: string;
  install: boolean;
  packageManager?: string;
  zaytra?: string;
  cli?: string;
}

function oneOf<T extends string>(value: string, allowed: readonly T[], label: string): T {
  if (!(allowed as readonly string[]).includes(value)) {
    throw new Error(`Unknown ${label} "${value}"; use one of: ${allowed.join(", ")}`);
  }
  return value as T;
}

export async function createCommand(directory: string, options: CreateCommandOptions) {
  console.log(chalk.cyan("\n✨ Zaytra project\n"));
  const project = await createProject(directory, {
    template: oneOf<ProjectTemplate>(options.template, PROJECT_TEMPLATES, "template"),
    install: options.install,
    ...(options.packageManager
      ? {
          packageManager: oneOf<PackageManager>(
            options.packageManager,
            PACKAGE_MANAGERS,
            "package manager",
          ),
        }
      : {}),
    ...(options.zaytra ? { zaytraSpec: options.zaytra } : {}),
    ...(options.cli ? { cliSpec: options.cli } : {}),
    log: (message) => console.log(chalk.gray(message)),
  });
  const cd = relative(process.cwd(), project.root) || ".";
  const run = project.packageManager === "npm" ? "npx" : project.packageManager;
  console.log(chalk.green(`\n✅ ${project.name} is ready\n`));
  console.log(
    [
      `  cd ${cd}`,
      ...(project.installed
        ? []
        : [
            `  ${project.packageManager} install`,
            `  ${run} zaytra specs sync`,
            `  ${run} zaytra codegen`,
          ]),
      "  docker compose up -d",
      `  ${run} zaytra db migrate`,
      `  ${run} zaytra build`,
      `  ${run} zaytra dev`,
      "",
      "  # in a second terminal: the admin gateway and the admin panel on http://localhost:8080",
      `  ZAYTRA_MODE=edge ${run} zaytra-runtime`,
      "",
    ].join("\n"),
  );
}
