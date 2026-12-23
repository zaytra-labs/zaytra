import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import type { ServiceDeclaration } from "./declaration.js";

/** Generated files and tests never contribute to the service source fingerprint. */
export function serviceSourceFiles(root: string): string[] {
  if (!existsSync(root)) {
    return [];
  }
  return readdirSync(root, { withFileTypes: true })
    .flatMap((entry): string[] => {
      if (["generated", "__generated__", "node_modules", "dist"].includes(entry.name)) {
        return [];
      }
      const file = join(root, entry.name);
      if (entry.isDirectory()) {
        return serviceSourceFiles(file);
      }
      return entry.isFile() &&
        /\.(ts|js|json|graphql)$/.test(entry.name) &&
        !/\.(test|spec|d)\.ts$/.test(entry.name)
        ? [file]
        : [];
    })
    .sort();
}
export function serviceSourceHash(root: string, externalFiles: readonly string[] = []): string {
  const hash = createHash("sha256");
  for (const file of [...new Set([...serviceSourceFiles(root), ...externalFiles])].sort()) {
    hash.update(relative(root, file).replaceAll("\\", "/"));
    hash.update("\0");
    hash.update(readFileSync(file));
    hash.update("\0");
  }
  return hash.digest("hex");
}
export interface GeneratedServiceMetadata {
  version: 1;
  sourceHash: string;
  declarationHash: string;
  externalSdl: string[];
}
export function declarationHash(declaration: unknown): string {
  return createHash("sha256").update(JSON.stringify(declaration)).digest("hex");
}
/** Source checkout: fail closed on stale sources. Packaged runtime: verify the bundled fingerprint. */
export function readGeneratedServiceDeclaration(
  directory: string,
  expectedHash: string,
  sourceRoot?: string,
): ServiceDeclaration<string> {
  const instruction = `Generated service declaration is missing or stale in ${directory}. Run "npx zaytra build" from the project root and restart the runtime.`;
  try {
    const metadata = JSON.parse(
      readFileSync(join(directory, "declaration.meta.json"), "utf8"),
    ) as GeneratedServiceMetadata;
    const declaration = JSON.parse(
      readFileSync(join(directory, "declaration.json"), "utf8"),
    ) as ServiceDeclaration<string>;
    if (
      metadata.version !== 1 ||
      metadata.sourceHash !== expectedHash ||
      metadata.declarationHash !== declarationHash(declaration)
    ) {
      throw new Error(instruction);
    }
    if (
      sourceRoot &&
      existsSync(sourceRoot) &&
      serviceSourceHash(
        sourceRoot,
        metadata.externalSdl.map((file) => join(sourceRoot, file)),
      ) !== expectedHash
    ) {
      throw new Error(instruction);
    }
    return declaration;
  } catch (error) {
    throw new Error(instruction, { cause: error });
  }
}
