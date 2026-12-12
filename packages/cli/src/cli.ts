#!/usr/bin/env node

import { testCommand } from "./commands/test.js";
import chalk from "chalk";
import { Command } from "commander";
import { ADMIN_DEV_DEFAULT_PORT } from "./admin/conventions.js";
import { addAdminCommand, addAppCommand, addServiceCommand } from "./commands/add.js";
import { adminBuildCommand, adminCodegenCommand, adminDevCommand } from "./commands/admin.js";
import { buildCommand } from "./commands/build.js";
import { createCommand } from "./commands/create.js";
import { deployGenerateCommand } from "./commands/deploy.js";
import { codegenCommand } from "./commands/codegen.js";
import { devCommand } from "./commands/dev.js";
import { e2eCodegenCommand, e2eTestCommand } from "./commands/e2e.js";
import { gatewayCommand } from "./commands/gateway.js";
import { validateCommand } from "./commands/validate.js";
import { migrateCommand } from "./commands/migrate.js";
import { openApiCommand } from "./commands/openapi.js";
import { prettierCommand } from "./commands/prettier.js";
import { schemaBuildCommand } from "./commands/schema.js";
import { setupCommand } from "./commands/setup.js";
import { skillsSyncCommand } from "./commands/skills.js";
import {
  specsCheckChangesCommand,
  specsComposeCommand,
  specsSyncCommand,
  specsValidateCommand,
} from "./commands/specs.js";
import cliPackage from "../package.json" with { type: "json" };
import { getProject, installedPackageManifest, type Project } from "./project.js";
import { discoverProjectUnits } from "./project-units.js";

/** Project of the current directory; outside a project the CLI shows help, and commands report an error. */
function currentProject(): Project | undefined {
  try {
    return getProject();
  } catch {
    return undefined;
  }
}

/**
 * The CLI and the `zaytra` package are versioned independently; `zaytra` depends on the exact
 * `@zaytra/cli` version it works with, and another CLI version breaks the build conventions.
 */
function warnOnVersionMismatch(project: Project): void {
  const installed = installedPackageManifest(project);
  const required = installed?.dependencies?.["@zaytra/cli"];
  if (installed && required && required !== cliPackage.version) {
    console.warn(
      chalk.yellow(
        `⚠️  zaytra ${installed.version} requires @zaytra/cli ${required}, but @zaytra/cli is ${cliPackage.version}; install @zaytra/cli@${required}`,
      ),
    );
  }
}

function unitNames(project: Project | undefined): string {
  try {
    return project
      ? discoverProjectUnits(project)
          .map((unit) => `${unit.kind}:${unit.name}`)
          .join(", ")
      : "";
  } catch {
    return "";
  }
}

const project = currentProject();
if (project) {
  warnOnVersionMismatch(project);
}

const program = new Command();
const buildServiceNames = unitNames(project);

program.name("zaytra").description("Zaytra development CLI").version(cliPackage.version);

program
  .command("create <directory>")
  .description("Create a Zaytra project with the fixed structure in a new directory")
  .option("-t, --template <template>", "Project template", "minimal")
  .option("--no-install", "Skip installing dependencies and generating types")
  .option("--package-manager <manager>", "npm, yarn or pnpm (default: the one running create)")
  .option("--zaytra <spec>", "Dependency specifier of zaytra, for example file:../zaytra.tgz")
  .option("--cli <spec>", "Dependency specifier of @zaytra/cli")
  .action(createCommand);

const add = program.command("add").description("Scaffold a unit of the project");
add
  .command("service <name>")
  .description("Add services/<name> and register it in zaytra.yml")
  .option("-r, --runtime <runtime>", "Runtime that runs the service (default: global.runtime)")
  .action(addServiceCommand);
add
  .command("app <code>")
  .description("Add apps/<code> and enable it in services.apps.applications")
  .action(addAppCommand);
add
  .command("admin [module]")
  .description("Add an admin module: admin/<module> of a service or apps/<code>/admin of an App")
  .option("-s, --service <name>", "Service that owns the module")
  .option("-a, --app <code>", "Project App whose UI the module is")
  .action(addAdminCommand);

const deploy = program.command("deploy").description("Generate portable deployment artifacts");
deploy
  .command("generate")
  .description(
    "Generate the deployment bundle into release/ next to the environment file, replacing it",
  )
  .requiredOption("-e, --environment <file>", "Environment deployment YAML")
  .option("-c, --config <file>", "Zaytra runtime configuration", "zaytra.yml")
  .option("--overrides <directory>", "Directory containing swarm/ overrides")
  .action(deployGenerateCommand);

// Build commands
program
  .command("build")
  .description("Check formatting and ESLint, type-check, and build packages and services")
  .option(
    "-s, --service <services...>",
    `Build specific service(s) or App(s). Available: ${buildServiceNames}`,
  )
  .option("-p, --packages", "Build only packages")
  .option("--parallel", "Build services in parallel")
  .option("--no-typecheck", "Skip project type checks")
  .option("--no-prettier", "Skip the Prettier formatting check")
  .option("--no-eslint", "Skip the ESLint check")
  .option("--image", "Build the Docker image of the project from its Dockerfile")
  .option("--tag <tag>", "Image tag (default: <package name>:<version>)")
  .option("-c, --config <file>", "Configuration that composes the image supergraph", "zaytra.yml")
  .action(buildCommand);

// Dev command
program
  .command("dev")
  .description("Start development environment (orchestrator)")
  .option("-r, --runtime <runtime>", "Run one configured runtime")
  .option("-s, --service <runtime>", "Deprecated alias for --runtime")
  .action(devCommand);

program
  .command("validate")
  .description("Run validation checks, including specs, for the current diff")
  .option("--base <ref>", "Check the change <ref>...HEAD, as CI does for a pull request")
  .option("--staged", "Check the staged change")
  .option("--allow-unchanged", "Accept implementation changes without spec changes")
  .action(validateCommand);

program
  .command("test")
  .description("Generate service artifacts and run unit tests")
  .option("-s, --service <services...>", "Test selected services")
  .action(testCommand);

// DB commands
const db = program.command("db").description("Database management commands");

db.command("migrate")
  .description("Run platform migrations, then migrations of project services and Apps")
  .option("-s, --service <service>", "Migrate specific service only")
  .option("-a, --app <app>", "Migrate specific hosted App only")
  .action(migrateCommand);

// Codegen command
program
  .command("codegen")
  .description("Generate GraphQL TypeScript types")
  .option("-s, --service <service>", "Generate for specific service only")
  .action(codegenCommand);

program
  .command("openapi")
  .description("Generate OpenAPI contracts")
  .option("-s, --service <service>", "Generate for specific service only")
  .action(openApiCommand);

// Gateway command
program.command("gateway").description("Start GraphQL federation gateway").action(gatewayCommand);

// Schema commands
const schema = program.command("schema").description("Manage GraphQL schemas");

schema
  .command("build")
  .description(
    "Export subgraph schemas and compose the supergraph into .zaytra/build/supergraph-admin.graphql",
  )
  .option("-c, --config <file>", "Configuration that selects subgraphs and endpoints")
  .action(schemaBuildCommand);

// Admin modules: admin/<module>/ and apps/<code>/admin/ as Module Federation remotes
const admin = program
  .command("admin")
  .description("Admin modules of the project: admin/<module>/ and apps/<code>/admin/");

admin
  .command("build")
  .description(
    "Build admin modules into .zaytra/build/admin/<module>/ and write .zaytra/build/admin/extensions.json",
  )
  .action(adminBuildCommand);

admin
  .command("dev")
  .description("Rebuild admin modules on change and serve them with dev descriptors")
  .option("-p, --port <port>", "Port of the module asset server", String(ADMIN_DEV_DEFAULT_PORT))
  .option("--origin <origin>", "Origin the browser uses to reach the asset server")
  .action(adminDevCommand);

admin
  .command("codegen")
  .description(
    "Generate typed documents for *.graphql of admin modules into <module>/__generated__/graphql.ts",
  )
  .action(adminCodegenCommand);

// E2E commands
const e2e = program.command("e2e").description("Playwright E2E scenarios from e2e/");

e2e
  .command("test [paths...]")
  .description("Run e2e/**/*.e2e.ts against the admin gateway")
  .option("-g, --grep <grep>", "Only run tests matching this regular expression")
  .option("--headed", "Run tests in headed mode")
  .option("--debug", "Run tests in debug mode with Playwright Inspector")
  .option("--workers <workers>", "Number of parallel workers", Number.parseInt)
  .option("--retries <retries>", "Number of retries for failed tests", Number.parseInt)
  .option("--reporter <reporter>", "Playwright reporter to use")
  .option("--update-snapshots", "Update snapshots with actual results")
  .action(e2eTestCommand);

e2e
  .command("codegen")
  .description("Generate operation types for e2e/**/*.graphql from the project supergraph")
  .action(e2eCodegenCommand);

// Executable specifications work the same way in the monorepo and in a customer project.
const specs = program
  .command("specs")
  .description("Executable specifications: validation, composition, platform sync, change check");

specs
  .command("validate")
  .description("Validate the specs of the project and the platform specs in specs/system/")
  .action(specsValidateCommand);

specs
  .command("compose <spec>")
  .description(
    "Compose the effective specification with recursive includes (zaytra:<id> for a platform spec)",
  )
  .option("-o, --output <file>", "Write the composed overview to a new file")
  .action(specsComposeCommand);

specs
  .command("sync")
  .description(
    "Write the rules, the schema and the platform specs of the installed zaytra into specs/",
  )
  .option(
    "--system-only",
    "Write only specs/system/ and keep the committed rules and schema, as CI does",
  )
  .action(specsSyncCommand);

specs
  .command("check-changes")
  .description("Fail when a file in the implementation of a spec changed without that spec")
  .option("--base <ref>", "Compare <ref>...HEAD, as CI does for a pull request")
  .option("--staged", "Compare the staged changes with HEAD, as the pre-commit hook does")
  .option("--allow-unchanged", "Accept a change that does not alter observable behaviour")
  .action(specsCheckChangesCommand);

// Agent skills come with the installed zaytra and are written into .claude/skills/.
program
  .command("skills")
  .description("Agent skills of the installed zaytra")
  .command("sync")
  .description("Write the agent skills of the installed zaytra into .claude/skills/zaytra-*")
  .action(skillsSyncCommand);

program
  .command("setup")
  .description(
    "Set up a checkout after installing (postinstall): activate the spec git hook, sync specs and skills",
  )
  .action(setupCommand);

// Formatting exists only in the framework monorepo; customer projects configure prettier.
if (project?.framework) {
  program
    .command("prettier [paths...]")
    .description("Format canonical project paths with Prettier")
    .option("--check", "Check formatting without changing files")
    .action(prettierCommand);
}

// Parse and run
// Convention and configuration errors are messages for the user, not CLI failures.
program.parseAsync().catch((error: unknown) => {
  console.error(chalk.red(`❌ ${error instanceof Error ? error.message : String(error)}`));
  process.exit(1);
});

// Show help if no command
if (!process.argv.slice(2).length) {
  console.log(
    chalk.cyan(`
  ███████╗██╗  ██╗ ██████╗ ██████╗  █████╗ ███╗   ██╗ █████╗
  ██╔════╝██║  ██║██╔═══██╗██╔══██╗██╔══██╗████╗  ██║██╔══██╗
  ███████╗███████║██║   ██║██████╔╝███████║██╔██╗ ██║███████║
  ╚════██║██╔══██║██║   ██║██╔═══╝ ██╔══██║██║╚██╗██║██╔══██║
  ███████║██║  ██║╚██████╔╝██║     ██║  ██║██║ ╚████║██║  ██║
  ╚══════╝╚═╝  ╚═╝ ╚═════╝ ╚═╝     ╚═╝  ╚═╝╚═╝  ╚═══╝╚═╝  ╚═╝
  `),
  );
  program.help();
}
