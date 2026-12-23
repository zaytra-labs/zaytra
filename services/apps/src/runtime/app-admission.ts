import { z } from "zod";
import type { AppManifest } from "@zaytra/app-sdk";

const text = z.string().trim().min(1).max(200);

/** Text of a template or an unresolved variable. It is not a review. */
const PLACEHOLDER = /REPLACE_WITH|\$\{/;

/** The reviewed decision to run an App. It belongs to the deployment, not to the App itself. */
const approvalSchema = z
  .object({
    /** Team that answers for the App in this deployment. */
    owner: text,
    supplier: text,
    /** Reviewed manifest version. Another version needs another review. */
    version: text,
    /** Outbound contracts the App may request from installations. */
    permissions: z.array(text).default([]),
    /** Host names of external systems the App sends data to. */
    destinations: z
      .array(z.string().regex(/^(?:\*\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*(?::\d{1,5})?$/))
      .default([]),
    /** Data that leaves the platform through the App, for example "recipient address, message". */
    data: text,
  })
  .strict();

export type AppApproval = z.infer<typeof approvalSchema>;

/**
 * Checks an enabled App against its approval in `services.apps.applications.<code>.approval`.
 * Staging and production require it. A sandbox checks an approval only when there is one.
 */
export function admitApp(
  manifest: Pick<AppManifest, "code" | "version" | "permissions">,
  approval: unknown,
  live: boolean,
): AppApproval | undefined {
  const path = `services.apps.applications.${manifest.code}.approval`;
  if (approval === undefined || approval === null) {
    if (live) {
      throw new Error(`App "${manifest.code}" is not approved: add ${path}`);
    }
    return undefined;
  }
  const parsed = approvalSchema.safeParse(approval);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((issue) => issue.path.join(".") || issue.message);
    throw new Error(`Invalid ${path}: ${[...new Set(fields)].join(", ")}`);
  }
  if (live) {
    const unfinished = Object.entries(parsed.data)
      .filter(([, value]) => [value].flat().some((item) => PLACEHOLDER.test(item)))
      .map(([field]) => field);
    if (unfinished.length) {
      throw new Error(`Invalid ${path}: replace the placeholder in ${unfinished.join(", ")}`);
    }
  }
  if (parsed.data.version !== manifest.version) {
    throw new Error(
      `${path} covers version ${parsed.data.version}, but the App version is ${manifest.version}`,
    );
  }
  const extra = manifest.permissions.filter((name) => !parsed.data.permissions.includes(name));
  if (extra.length) {
    throw new Error(`${path} does not cover permissions: ${extra.join(", ")}`);
  }
  return parsed.data;
}

/** One inventory line per running App. It names secrets and never contains their values. */
export function appInventory(manifest: AppManifest, approval: AppApproval | undefined) {
  return {
    app: manifest.code,
    version: manifest.version,
    owner: approval?.owner ?? null,
    supplier: approval?.supplier ?? null,
    data: approval?.data ?? null,
    destinations: approval?.destinations ?? [],
    permissions: manifest.permissions,
    capabilities: manifest.capabilities.map(({ key }) => key),
    secrets: manifest.secrets.adminWritable,
    publicHttp: manifest.http.public,
    workflows: Object.entries(manifest.workflows).map(([name, workflow]) => ({
      name,
      execution: workflow.execution,
    })),
  };
}
