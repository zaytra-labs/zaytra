import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { ChildSupervisor } from "./child-supervisor.js";

/** A child that exits `delayMs` after SIGTERM, or ignores it when `delayMs` is null. */
async function child(delayMs: number | null) {
  const onTerm =
    delayMs === null ? "() => {}" : `() => setTimeout(() => process.exit(0), ${delayMs})`;
  const process_ = spawn(
    process.execPath,
    ["-e", `process.on("SIGTERM", ${onTerm}); console.log("ready"); setInterval(() => {}, 1000);`],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  await once(process_.stdout!, "data");
  return process_;
}

describe("ChildSupervisor", () => {
  it("SC-pj9c: a signal during a restart waits for the same stop", async () => {
    const supervisor = new ChildSupervisor(5_000);
    const running = await child(200);
    supervisor.attach(running);
    const restart = supervisor.stop();
    const signal = supervisor.stop();
    assert.equal(signal, restart);
    await signal;
    assert.equal(running.signalCode ?? running.exitCode, 0);
  });

  it("SC-pj9c: kills a child that ignores SIGTERM after the timeout", async () => {
    const supervisor = new ChildSupervisor(200);
    const running = await child(null);
    supervisor.attach(running);
    await supervisor.stop();
    assert.equal(running.signalCode, "SIGKILL");
  });

  it("SC-pj9c: kills a child that ignores SIGTERM when the CLI exits without stopping it", async () => {
    const directory = mkdtempSync(join(tmpdir(), "zaytra-supervisor-"));
    try {
      const script = join(directory, "exit.ts");
      const supervisor = fileURLToPath(new URL("./child-supervisor.ts", import.meta.url));
      writeFileSync(
        script,
        [
          'import { spawn } from "node:child_process";',
          `import { ChildSupervisor } from ${JSON.stringify(supervisor)};`,
          "const supervisor = new ChildSupervisor(300);",
          'const child = spawn(process.execPath, ["-e", "process.on(\'SIGTERM\', () => {}); setInterval(() => {}, 1000);"], { stdio: "ignore", detached: true });',
          "supervisor.attach(child);",
          'process.on("exit", () => supervisor.signalOnExit());',
          "console.log(child.pid);",
          "setTimeout(() => process.exit(1), 200);",
        ].join("\n"),
      );
      const tsx = createRequire(import.meta.url).resolve("tsx/cli");
      const result = spawnSync(process.execPath, [tsx, script], { encoding: "utf8" });
      assert.equal(result.status, 1, result.stderr);
      const pid = Number(result.stdout.trim());
      assert.ok(pid > 0);
      // A killed orphan may stay a zombie where PID 1 does not reap it, as in some containers.
      const alive = () => {
        try {
          process.kill(pid, 0);
        } catch {
          return false;
        }
        const status = existsSync(`/proc/${pid}/status`)
          ? readFileSync(`/proc/${pid}/status`, "utf8")
          : "";
        return !/^State:\s+Z/m.test(status);
      };
      await sleep(100);
      assert.equal(alive(), true, "SIGTERM alone does not stop the child");
      await sleep(1_000);
      assert.equal(alive(), false, "the watchdog kills the child after the timeout");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
