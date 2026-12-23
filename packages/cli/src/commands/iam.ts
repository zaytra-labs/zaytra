import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { PlatformManifestSchema, resolveManifestUnits } from "@zaytra/service-config/platform";
import { getProject, importSourceModule, type Project } from "../project.js";
import { iamDatabaseUrl, iamInternalOrigin } from "../scripts/migrate.js";

interface Operator {
  bootstrapOwner(
    databaseUrl: string,
    origin: string,
    userId: string,
    operatorId: string,
  ): Promise<boolean>;
  rotateRootKeys(
    databaseUrl: string,
    input: { from: number; to: number; endApplicationSessions: boolean },
  ): Promise<
    | { status: "applications-pending"; applications: number }
    | { status: "locked"; remaining: number }
    | { status: "rotated"; applications: number; records: number; versionsInUse: number[] }
  >;
}

export async function loadOperator(project: Project = getProject()): Promise<Operator> {
  // The runtime image has the layout of the monorepo without its sources.
  const source = join(project.root, "services/iam/src/operator.ts");
  if (project.framework && existsSync(source)) {
    return importSourceModule<Operator>(source);
  }
  const manifest = PlatformManifestSchema.parse(
    JSON.parse(readFileSync(project.platformManifest, "utf8")),
  );
  const iam = resolveManifestUnits(manifest.services, dirname(project.platformManifest)).get("iam");
  if (!iam) {
    throw new Error("The platform does not include IAM");
  }
  const runtime = await import(pathToFileURL(iam.entry).href);
  return runtime.loadIamOperator();
}

// Drizzle wraps PostgreSQL errors in a cause. Query text, bind parameters and
// connection details must never reach the CLI error handler.
export function bootstrapOwnerFailure(error: unknown): Error {
  return operatorFailure(
    error,
    "The Owner bootstrap command failed. Check the IAM configuration and database availability.",
  );
}

/** Messages of the IAM keyring. They name no key, record or realm. */
const UNREADABLE_RECORD = new Set([
  "Application auth secret could not be decrypted",
  "Application auth secret envelope is invalid",
]);

export function operatorFailure(error: unknown, fallback: string): Error {
  const seen = new Set<object>();
  while (error && typeof error === "object" && !seen.has(error)) {
    seen.add(error);
    if (error instanceof Error && error.message === "IAM HTTP unavailable") {
      return new Error(
        "Cannot connect to IAM. Check the configured internal URL and the IAM HTTP listener.",
      );
    }
    if (error instanceof Error && error.message === "IAM root keys unavailable") {
      return new Error(
        "IAM root keys are not usable. IAM_APPLICATION_AUTH_ROOT_KEYS must be a JSON map of version to a base64-encoded 32-byte key and must contain both versions.",
      );
    }
    if (error instanceof Error && UNREADABLE_RECORD.has(error.message)) {
      return new Error(
        "A stored IAM secret cannot be decrypted. The key of its version differs from the one that encrypted it, or the record is damaged. Completed records stay rotated; restore the correct key and repeat the command.",
      );
    }
    const code = "code" in error ? error.code : undefined;
    switch (code) {
      case "42P01":
      case "42703":
      case "3F000":
      case "42883":
        return new Error(
          "IAM database schema is incomplete. Check the target database and run zaytra db migrate.",
        );
      case "28P01":
      case "28000":
      case "42501":
        return new Error(
          "IAM database access denied. Check the database credentials and permissions.",
        );
      case "ECONNREFUSED":
      case "ECONNRESET":
      case "ENOTFOUND":
      case "ETIMEDOUT":
      case "EHOSTUNREACH":
      case "57P03":
        return new Error(
          "Cannot connect to the IAM database. Check the database address and availability.",
        );
    }
    error = "cause" in error ? error.cause : undefined;
  }
  return new Error(fallback);
}

function requireIamDatabaseUrl(): string {
  let databaseUrl: string | null;
  try {
    databaseUrl = iamDatabaseUrl(getProject());
  } catch {
    throw new Error(
      "Cannot read the IAM database configuration. Check zaytra.yml and the environment.",
    );
  }
  if (!databaseUrl) {
    throw new Error("Missing IAM database configuration");
  }
  return databaseUrl;
}

export async function bootstrapOwnerCommand(userId: string) {
  const operatorId = process.env.IAM_OPERATOR_ID?.trim();
  if (!operatorId) {
    throw new Error("IAM_OPERATOR_ID must identify the operator running this command");
  }
  if (!userId.trim()) {
    throw new Error("A platform user ID is required");
  }
  const databaseUrl = requireIamDatabaseUrl();
  const origin = iamInternalOrigin(getProject());
  if (!origin) {
    throw new Error("Missing admin.auth.internal_url for IAM bootstrap");
  }
  const operator = await loadOperator();
  let outcome: boolean;
  try {
    outcome = await operator.bootstrapOwner(databaseUrl, origin, userId, operatorId);
  } catch (error) {
    throw bootstrapOwnerFailure(error);
  }
  if (!outcome) {
    throw new Error(
      "Owner bootstrap denied. Check the verified platform account and existing Owner.",
    );
  }
  console.log("Instance Owner assigned.");
}

function keyVersion(value: string, option: string): number {
  if (!/^[1-9]\d{0,8}$/.test(value)) {
    throw new Error(`${option} must be a positive integer key version`);
  }
  return Number(value);
}

export async function rotateKeysCommand(options: {
  from: string;
  to: string;
  endApplicationSessions?: boolean;
}) {
  const from = keyVersion(options.from, "--from");
  const to = keyVersion(options.to, "--to");
  if (from === to) {
    throw new Error("--from and --to must name different key versions");
  }
  if (process.env.IAM_APPLICATION_AUTH_ACTIVE_KEY_VERSION !== String(to)) {
    throw new Error(
      `IAM_APPLICATION_AUTH_ACTIVE_KEY_VERSION must already be ${to}. Deploy the new active version first.`,
    );
  }
  const databaseUrl = requireIamDatabaseUrl();
  const operator = await loadOperator();
  const result = await operator
    .rotateRootKeys(databaseUrl, {
      from,
      to,
      endApplicationSessions: options.endApplicationSessions ?? false,
    })
    .catch((error: unknown) => {
      throw operatorFailure(
        error,
        "Key rotation failed. Check the IAM database and its log. The command can be repeated.",
      );
    });
  switch (result.status) {
    case "applications-pending":
      throw new Error(
        `${result.applications} application realms use version ${from}. Rotation signs their users out. Repeat with --end-application-sessions to accept that. Nothing was changed.`,
      );
    case "locked":
      throw new Error(
        `${result.remaining} records of version ${from} are in use. Repeat the command to finish.`,
      );
    case "rotated":
      console.log(
        `Rotated ${result.applications} application realms and ${result.records} records to version ${to}. Versions in use: ${result.versionsInUse.join(", ")}.`,
      );
  }
}
