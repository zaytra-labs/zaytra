import { spawn, type ChildProcess } from "node:child_process";

/**
 * Owns one child process at a time. Every caller of `stop()` waits for the same stop operation, so
 * a shutdown signal that arrives while a restart is stopping the child waits for it to exit too, and
 * the forced kill after the timeout is never lost.
 */
export class ChildSupervisor {
  private child: ChildProcess | null = null;
  private stopping: Promise<void> | null = null;

  constructor(private readonly stopTimeoutMs: number) {}

  /** Starts supervising a newly spawned child; the previous one must be stopped first. */
  attach(child: ChildProcess): void {
    if (this.running(this.child)) {
      throw new Error("The previous child process is still running");
    }
    this.child = child;
  }

  /** SIGTERM, then SIGKILL after the timeout; resolves once the child has exited. */
  stop(): Promise<void> {
    if (this.stopping) {
      return this.stopping;
    }
    const child = this.child;
    if (!this.running(child)) {
      this.child = null;
      return Promise.resolve();
    }
    this.stopping = new Promise<void>((resolve) => {
      const forceKill = setTimeout(() => child.kill("SIGKILL"), this.stopTimeoutMs);
      const settle = () => {
        clearTimeout(forceKill);
        child.off("exit", settle);
        child.off("error", settle);
        resolve();
      };
      child.once("exit", settle);
      child.once("error", settle);
      if (!child.kill("SIGTERM")) {
        settle();
      }
    }).finally(() => {
      if (this.child === child) {
        this.child = null;
      }
      this.stopping = null;
    });
    return this.stopping;
  }

  /**
   * For `process.on("exit")`, where nothing can be awaited and the CLI's timers no longer run: sends
   * SIGTERM and leaves a detached watchdog that sends SIGKILL if the child outlives the timeout.
   */
  signalOnExit(): void {
    const child = this.child;
    if (!this.running(child) || child.pid === undefined) {
      return;
    }
    child.kill("SIGTERM");
    spawn(process.execPath, ["-e", WATCHDOG, String(child.pid), String(this.stopTimeoutMs)], {
      detached: true,
      stdio: "ignore",
    }).unref();
  }

  private running(child: ChildProcess | null): child is ChildProcess {
    return !!child && child.exitCode === null && child.signalCode === null;
  }
}

/** Kills the process `argv[1]` with SIGKILL if it still runs after `argv[2]` milliseconds. */
const WATCHDOG = `
const [pid, timeout] = process.argv.slice(1).map(Number);
const alive = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
const deadline = Date.now() + timeout;
setInterval(() => {
  if (!alive()) process.exit(0);
  if (Date.now() >= deadline) { try { process.kill(pid, "SIGKILL"); } catch {} process.exit(0); }
}, 100);
`;
