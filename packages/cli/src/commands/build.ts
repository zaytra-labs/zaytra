import { generateProjectServices } from "../service-generation/generate.js";
import chalk from "chalk";
import ora from "ora";
import { execa } from "execa";
import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { writeUnitsManifest } from "../platform-manifest.js";
import { getProject, type Project } from "../project.js";
import {
  BOOTSTRAP_NAME,
  bootstrapDir,
  buildBootstrap,
  buildUnits,
  printSummary,
} from "../scripts/build-services.js";
import { discoverProjectUnits, type ProjectUnit } from "../project-units.js";
import { buildGatewayConfig } from "../scripts/gateway.js";
import { prettierArgs } from "./prettier.js";

interface BuildOptions {
  image?: boolean;
  tag?: string;
  config?: string;
  service?: string[];
  packages?: boolean;
  parallel?: boolean;
  typecheck?: boolean;
  prettier?: boolean;
  eslint?: boolean;
}

async function checkFormatting(paths: string[], rootDir: string): Promise<boolean> {
  const spinner = ora(`Checking formatting for ${paths.length} project path(s)...`).start();

  try {
    await execa("yarn", prettierArgs(paths, true), {
      cwd: rootDir,
      stdio: "pipe",
    });
    spinner.succeed("Formatting check passed");
    return true;
  } catch (error: any) {
    spinner.fail("Formatting check failed");
    // Prettier writes its heading to stdout and the failed file list to stderr.
    // Keep both streams: choosing stdout first hides the actionable filenames.
    const output = [error.stdout, error.stderr].filter(Boolean).join("\n") || error.message;
    if (output) {
      console.error(chalk.gray(output));
    }
    return false;
  }
}

async function checkEslint(paths: string[], rootDir: string): Promise<boolean> {
  if (paths.length === 0) {
    return true;
  }

  const spinner = ora(`Running ESLint for ${paths.length} path(s)...`).start();

  try {
    await execa("eslint", ["--no-error-on-unmatched-pattern", ...paths], {
      cwd: rootDir,
      preferLocal: true,
      stdio: "pipe",
    });
    spinner.succeed("ESLint passed");
    return true;
  } catch (error: any) {
    spinner.fail("ESLint failed");
    const output = [error.stdout, error.stderr].filter(Boolean).join("\n") || error.message;
    if (output) {
      console.error(chalk.gray(output));
    }
    return false;
  }
}

async function typeCheckService(
  serviceName: string,
  servicePath: string,
): Promise<{ name: string; success: boolean; errors?: string }> {
  try {
    await execa("tsc", ["--noEmit", "--pretty", "false"], {
      cwd: servicePath,
      preferLocal: true,
      stdio: "pipe",
    });
    return { name: serviceName, success: true };
  } catch (error: any) {
    const errors = [error.stdout, error.stderr].filter(Boolean).join("\n") || error.message;
    return { name: serviceName, success: false, errors };
  }
}

async function typeCheck(targets: { name: string; path: string }[]): Promise<boolean> {
  const spinner = ora(`Type checking ${targets.length} project unit(s)...`).start();

  const results = await Promise.all(
    targets.map((target) => typeCheckService(target.name, target.path)),
  );

  const failed = results.filter((r) => !r.success);

  if (failed.length === 0) {
    spinner.succeed("Type check passed");
    return true;
  }

  spinner.fail(`Type check failed for ${failed.length} unit(s)`);
  for (const result of failed) {
    console.error(chalk.red(`\n❌ ${result.name}:`));
    if (result.errors) {
      console.error(chalk.gray(result.errors));
    }
  }
  return false;
}

/** Units by `--service`; an App is built together with the `apps` service that loads it. */
function selectUnits(allUnits: ProjectUnit[], names: string[] | undefined): ProjectUnit[] {
  if (!names || names.length === 0) {
    return allUnits;
  }
  const allNames = allUnits.map((unit) => unit.name);
  const invalid = names.filter((name) => !allNames.includes(name) && name !== BOOTSTRAP_NAME);
  if (invalid.length > 0) {
    console.error(chalk.red(`\n❌ Unknown project unit(s): ${invalid.join(", ")}`));
    console.error(chalk.gray(`   Available: ${allNames.join(", ")}`));
    process.exit(1);
  }
  const selected = allUnits.filter((unit) => names.includes(unit.name));
  if (selected.some((unit) => unit.kind === "service" && unit.name === "apps")) {
    for (const app of allUnits.filter((unit) => unit.kind === "app")) {
      if (!selected.includes(app)) {
        selected.push(app);
      }
    }
  }
  return selected;
}

async function buildStage(label: string, units: ProjectUnit[], parallel?: boolean) {
  if (units.length === 0) {
    return;
  }
  console.log(chalk.gray(`\nBuilding ${units.length} ${label}${parallel ? " (parallel)" : ""}...`));
  const results = await buildUnits(units, parallel);
  printSummary(results);
  if (results.some((result) => !result.success)) {
    process.exit(1);
  }
}

/**
 * Framework monorepo build: formatting, ESLint, packages, typecheck and the build of each unit,
 * bootstrap, the gateway config and `.zaytra/build/platform.json`.
 */
async function buildFramework(project: Project, options: BuildOptions) {
  const rootDir = project.root;
  const allUnits = discoverProjectUnits(project);
  const unitsToProcess = selectUnits(allUnits, options.service);
  const withBootstrap = !options.service?.length || options.service.includes(BOOTSTRAP_NAME);

  const projectPaths = options.packages
    ? ["packages"]
    : [
        "packages",
        ...unitsToProcess.map((unit) => relative(rootDir, unit.path)),
        ...(withBootstrap ? [relative(rootDir, bootstrapDir(project))] : []),
      ];

  if (options.prettier !== false) {
    const formattingPassed = await checkFormatting(projectPaths, rootDir);
    if (!formattingPassed) {
      process.exit(1);
    }
  }

  if (options.eslint !== false && !options.packages) {
    const eslintPaths = unitsToProcess.flatMap((unit) => {
      const unitPath = relative(rootDir, unit.path);
      return [`${unitPath}/**/*.graphql`, `${unitPath}/**/*.ts`];
    });
    const eslintPassed = await checkEslint(eslintPaths, rootDir);
    if (!eslintPassed) {
      process.exit(1);
    }
  }
  // Packages must exist before Apps and services resolve workspace declarations.
  const packagesSpinner = ora("Building packages...").start();
  try {
    await execa("node", ["packages/esbuild.js"], {
      cwd: rootDir,
      stdio: "pipe",
    });
    packagesSpinner.succeed("Packages built");
  } catch (error) {
    packagesSpinner.fail("Packages build failed");
    console.error(chalk.red((error as Error).message));
    process.exit(1);
  }

  if (options.packages) {
    console.log(chalk.green("\n✅ Build complete!\n"));
    return;
  }

  for (const [label, kind] of [
    ["Apps", "app"],
    ["services", "service"],
  ] as const) {
    const units = unitsToProcess.filter((unit) => unit.kind === kind);
    if (units.length === 0) {
      continue;
    }
    if (options.typecheck !== false && !(await typeCheck(units))) {
      process.exitCode = 1;
      return;
    }
    await buildStage(label, units, options.parallel);
  }

  if (withBootstrap) {
    if (
      options.typecheck !== false &&
      !(await typeCheck([{ name: BOOTSTRAP_NAME, path: bootstrapDir(project) }]))
    ) {
      process.exitCode = 1;
      return;
    }
    const result = await buildBootstrap();
    printSummary([result]);
    if (!result.success) {
      process.exit(1);
    }
  }

  await buildGatewayConfig(join(rootDir, "infra", "federation"), "admin");
  await writeManifest(project);
}

/**
 * Client project build: ESLint with `zaytra/eslint` (explicit `@Inject`, ban on internal packages),
 * a single `tsc --noEmit` over the root tsconfig, building services and Apps into `.zaytra/build/` and
 * `.zaytra/build/project.json`.
 */
async function buildClient(project: Project, options: BuildOptions) {
  if (options.packages) {
    console.error(chalk.red("❌ --packages builds framework packages and is not available here"));
    process.exit(1);
  }
  const allUnits = discoverProjectUnits(project);
  const unitsToProcess = selectUnits(allUnits, options.service);
  const unitPaths = unitsToProcess.map((unit) => relative(project.root, unit.path));

  if (options.eslint !== false && unitPaths.length > 0) {
    if (!ESLINT_CONFIG_FILES.some((file) => existsSync(join(project.root, file)))) {
      console.error(
        chalk.red(
          `❌ ESLint configuration is missing; add eslint.config.js exporting zaytra/eslint`,
        ),
      );
      process.exit(1);
    }
    if (!(await checkEslint(unitPaths, project.root))) {
      process.exit(1);
    }
  }
  // Without units tsc finds no input files and exits with an error.
  if (
    options.typecheck !== false &&
    unitsToProcess.length > 0 &&
    !(await typeCheck([{ name: "project", path: project.root }]))
  ) {
    process.exitCode = 1;
    return;
  }

  await buildStage("units", unitsToProcess, options.parallel);
  await writeManifest(project);
}

/**
 * Project image (D10, D16): the template `Dockerfile` builds units, admin modules and the supergraph from
 * the `--config` configuration inside the image, so the result does not depend on the working tree's `.zaytra/`.
 */
async function buildImage(project: Project, options: BuildOptions) {
  if (project.framework) {
    console.error(
      chalk.red("❌ The framework image is built from deploy/images/runtime.Dockerfile"),
    );
    process.exit(1);
  }
  const dockerfile = join(project.root, "Dockerfile");
  if (!existsSync(dockerfile)) {
    console.error(
      chalk.red("❌ Dockerfile is missing; restore it from the zaytra create template"),
    );
    process.exit(1);
  }
  const config = options.config ?? "zaytra.yml";
  if (!existsSync(join(project.root, config))) {
    console.error(chalk.red(`❌ Configuration ${config} is not found in the project`));
    process.exit(1);
  }
  const manifest = JSON.parse(readFileSync(join(project.root, "package.json"), "utf8")) as {
    name?: string;
    version?: string;
  };
  const tag = options.tag ?? `${manifest.name ?? "zaytra-project"}:${manifest.version ?? "latest"}`;
  console.log(chalk.gray(`docker build -t ${tag} (supergraph by ${config})`));
  await execa(
    "docker",
    ["build", "--file", dockerfile, "--tag", tag, "--build-arg", `ZAYTRA_CONFIG=${config}`, "."],
    { cwd: project.root, stdio: "inherit" },
  );
  console.log(chalk.green(`\n✅ Image ${tag}\n`));
}

const ESLINT_CONFIG_FILES = ["eslint.config.js", "eslint.config.mjs", "eslint.config.ts"];

async function writeManifest(project: Project) {
  const manifestPath = await writeUnitsManifest(project);
  console.log(chalk.gray(`\nUnits manifest: ${relative(project.root, manifestPath)}`));
  console.log(chalk.green("\n✅ Build complete!\n"));
}

export async function buildCommand(options: BuildOptions) {
  console.log(chalk.cyan("\n🔨 Zaytra Build\n"));
  const project = getProject();
  if (options.image) {
    await buildImage(project, options);
    return;
  }
  if (!options.packages) {
    generateProjectServices(project, options.service);
    const { generateServiceGraphql } = await import("../scripts/codegen.js");
    for (const unit of discoverProjectUnits(project).filter(
      (unit) => !options.service || options.service.includes(unit.name),
    )) {
      await generateServiceGraphql(unit, project);
    }
  }
  if (project.framework) {
    await buildFramework(project, options);
  } else {
    await buildClient(project, options);
  }
}
