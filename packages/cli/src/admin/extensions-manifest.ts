import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  AdminExtensionsManifestSchema,
  type AdminExtensionsManifest,
  type BuiltAdminExtensionInput,
} from "@zaytra/service-config/platform";
import type { ResolvedAdminModule } from "./config.js";

/**
 * Orders the `mf-manifest.json` lists by `id`. rspack processes shared modules in parallel,
 * and their order in the manifest changes from build to build; without sorting an unchanged module would get
 * a new `contentHash`. The MF runtime does not use the order.
 */
export function normalizeMfManifest(manifestFile: string): void {
  const manifest = JSON.parse(readFileSync(manifestFile, "utf8")) as Record<string, unknown>;
  for (const key of ["shared", "remotes", "exposes"]) {
    const list = manifest[key];
    if (Array.isArray(list)) {
      list.sort((left: { id?: string }, right: { id?: string }) => {
        const [first, second] = [String(left.id), String(right.id)];
        if (first === second) {
          return 0;
        }
        return first < second ? -1 : 1;
      });
    }
  }
  writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
}

/** Remote `contentHash`: SHA-256 of the `mf-manifest.json` bytes in hex, as the shell verifies it. */
export function computeContentHash(manifestFile: string): string {
  return createHash("sha256").update(readFileSync(manifestFile)).digest("hex");
}

/** The `extensions.json` entry of a built module. */
export function builtExtensionEntry(
  module: ResolvedAdminModule,
  remote: { manifestUrl: string; contentHash: string },
  locales: readonly string[],
): BuiltAdminExtensionInput {
  return {
    module: module.source.module,
    owner: { ...module.owner },
    remote: { ...remote },
    locales: [...locales],
    extension: module.config.extension,
  };
}

/** Manifest validated against the `apps` service schema: a shape error shows up at build time, not at startup. */
export function createExtensionsManifest(
  entries: readonly BuiltAdminExtensionInput[],
): AdminExtensionsManifest {
  const parsed = AdminExtensionsManifestSchema.safeParse({
    version: 1,
    extensions: [...entries].sort((left, right) => left.module.localeCompare(right.module)),
  });
  if (!parsed.success) {
    throw new Error(
      `Invalid admin extensions manifest: ${parsed.error.issues
        .map((issue) => `${issue.path.join(".") || "<root>"}: ${issue.message}`)
        .join("; ")}`,
    );
  }
  return parsed.data;
}

/** Atomic write: the `apps` service does not read a half-written file. */
export function writeExtensionsManifest(file: string, manifest: AdminExtensionsManifest): void {
  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(manifest, null, 2)}\n`);
  renameSync(temporary, file);
}
