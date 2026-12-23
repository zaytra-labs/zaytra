import { existsSync } from "node:fs";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";

/** Release directory next to the environment profile; not stored in git and overwritten by generation. */
export const releaseDirectory = "release";

/**
 * Replaces the release directory with a new bundle.
 *
 * The bundle is assembled in a temporary directory and replaces the previous one only after a successful write.
 */
export async function writeRelease(output: string, files: Record<string, string>) {
  const out = resolve(output);
  const temp = join(dirname(out), `.${basename(out)}-${process.pid}.tmp`);
  const old = join(dirname(out), `.${basename(out)}-${process.pid}.old`);
  await rm(temp, { recursive: true, force: true });
  await mkdir(temp, { recursive: true });
  try {
    for (const [name, content] of Object.entries(files)) {
      await mkdir(dirname(join(temp, name)), { recursive: true });
      await writeFile(join(temp, name), content, { mode: 0o600 });
    }
    if (existsSync(out)) {
      await rename(out, old);
    }
    await rename(temp, out);
  } catch (error) {
    await rm(temp, { recursive: true, force: true });
    if (existsSync(old) && !existsSync(out)) {
      await rename(old, out);
    }
    throw error;
  }
  await rm(old, { recursive: true, force: true });
  return out;
}
