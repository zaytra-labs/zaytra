import { execa, type ExecaError } from "execa";
import { getProject } from "../project.js";

export const DEFAULT_PRETTIER_PATHS = [
  "services",
  "packages",
  "apps",
  "infra/federation",
  "admin",
] as const;

interface PrettierOptions {
  check?: boolean;
}

export function prettierArgs(paths: readonly string[], check: boolean): string[] {
  return [
    "prettier",
    "--config",
    ".prettierrc.json",
    "--ignore-unknown",
    check ? "--check" : "--write",
    ...(paths.length > 0 ? paths : DEFAULT_PRETTIER_PATHS),
  ];
}

export async function prettierCommand(paths: string[], options: PrettierOptions): Promise<void> {
  try {
    await execa("yarn", prettierArgs(paths, options.check === true), {
      cwd: getProject().root,
      stdio: "inherit",
    });
  } catch (error) {
    process.exitCode = (error as ExecaError).exitCode ?? 1;
  }
}
