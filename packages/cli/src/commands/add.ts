import chalk from "chalk";
import { platformUnitNames } from "../admin/build.js";
import { getProject } from "../project.js";
import { discoverProjectUnits } from "../project-units.js";
import {
  scaffoldAdmin,
  scaffoldApp,
  scaffoldService,
  type ScaffoldResult,
  type TakenNames,
} from "../scaffold/units.js";

interface AddServiceOptions {
  runtime?: string;
}

interface AddAdminOptions {
  service?: string;
  app?: string;
}

/** Platform names from the installed `zaytra` and the project units. */
function takenNames(): { root: string; taken: TakenNames } {
  const project = getProject();
  if (project.framework) {
    throw new Error(
      "zaytra add scaffolds client projects; platform units of the monorepo are written by hand",
    );
  }
  const platform = platformUnitNames(project.platformManifest);
  const units = discoverProjectUnits(project);
  return {
    root: project.root,
    taken: {
      services: new Set([
        ...platform.services,
        ...units.filter((unit) => unit.kind === "service").map((unit) => unit.name),
      ]),
      apps: new Set([
        ...platform.apps,
        ...units.filter((unit) => unit.kind === "app").map((unit) => unit.name),
      ]),
    },
  };
}

function report(result: ScaffoldResult) {
  console.log(chalk.green(`\n✅ ${result.directory}`));
  for (const file of result.files) {
    console.log(chalk.gray(`  + ${file}`));
  }
  for (const note of result.notes) {
    console.log(chalk.gray(`  ${note}`));
  }
  const next = ["zaytra codegen"];
  if (result.addedDependencies.length > 0) {
    console.log(chalk.gray(`  package.json: ${result.addedDependencies.join(", ")}`));
    next.unshift("install dependencies");
  }
  console.log(chalk.cyan(`\nNext: ${next.join(", then ")}\n`));
}

export function addServiceCommand(name: string, options: AddServiceOptions) {
  const { root, taken } = takenNames();
  report(scaffoldService(root, name, taken, options));
}

export function addAppCommand(code: string) {
  const { root, taken } = takenNames();
  report(scaffoldApp(root, code, taken));
}

export function addAdminCommand(module: string | undefined, options: AddAdminOptions) {
  const { root, taken } = takenNames();
  if (Boolean(options.service) === Boolean(options.app)) {
    throw new Error("Pass the owner of the module: --service <name> or --app <code>");
  }
  if (options.app) {
    if (module && module !== options.app) {
      throw new Error(`UI of an App is the module "${options.app}"; omit the module name`);
    }
    report(scaffoldAdmin(root, options.app, { kind: "app", name: options.app }, taken));
    return;
  }
  report(
    scaffoldAdmin(
      root,
      module ?? options.service!,
      { kind: "service", name: options.service! },
      taken,
    ),
  );
}
