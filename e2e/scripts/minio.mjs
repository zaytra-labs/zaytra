import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { standPort, STAND_SUFFIX } from "../fixtures/stand.ts";

// Building the pinned source does not depend on the availability of a prebuilt image.
const revision = "0d7408fc9969caf07de6a8c3a84f9fbb10a6739e";
const directory = resolve(".zaytra/migration/minio");
const source = resolve(directory, "source");
const binary = resolve(directory, `minio-${revision}`);
mkdirSync(directory, { recursive: true });
async function run(command, args, options = {}) {
  const child = spawn(command, args, { stdio: "inherit", ...options });
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => child.kill(signal));
  }
  await new Promise((accept, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) =>
      code === 0 || signal === "SIGTERM" || signal === "SIGINT"
        ? accept()
        : reject(new Error(`${command} failed: ${code ?? signal}`)),
    );
  });
}
if (!existsSync(binary)) {
  if (!existsSync(source)) {
    await run("git", [
      "clone",
      "--depth=1",
      "--branch",
      "RELEASE.2025-04-22T22-12-26Z",
      "https://github.com/minio/minio.git",
      source,
    ]);
  }
  await run("git", ["checkout", "--detach", revision], { cwd: source });
  await run(process.env.GO_BINARY ?? "go", ["build", "-buildvcs=false", "-o", binary, "."], {
    cwd: source,
  });
}
await run(
  binary,
  [
    "server",
    "--address",
    `127.0.0.1:${standPort(19000)}`,
    "--console-address",
    `127.0.0.1:${standPort(19001)}`,
    resolve(directory, `data${STAND_SUFFIX}`),
  ],
  {
    env: { ...process.env, MINIO_ROOT_USER: "minioadmin", MINIO_ROOT_PASSWORD: "minioadmin" },
  },
);
