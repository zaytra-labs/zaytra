import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import type { Store } from "../store.js";

type Leases = Pick<Store, "acquire" | "renew" | "release">;
// Confirms the lease right before a change that cannot be undone.
export type Guard = () => Promise<void>;

const heartbeat = 20_000;
const pause = 250;

// Checkouts, plan changes and seat updates read the provider and then write to it, so only one of
// them may run per organization. The lease lives in a row, because a transaction must not stay open
// during provider calls. It expires a minute after a crash. Returns null when it stays taken.
export async function exclusive<T extends object>(
  repo: Leases,
  org: string,
  run: (guard: Guard) => Promise<T>,
  wait = 10_000,
): Promise<T | null> {
  const token = randomUUID();
  const deadline = Date.now() + wait;
  while (!(await repo.acquire(org, token))) {
    if (Date.now() >= deadline) {
      return null;
    }
    await sleep(pause);
  }
  const guard = async () => {
    if (!(await repo.renew(org, token))) {
      throw Error("Billing lease lost");
    }
  };
  // A failed renewal is reported by the next guard.
  const timer = setInterval(() => void guard().catch(() => {}), heartbeat);
  timer.unref();
  try {
    return await run(guard);
  } finally {
    clearInterval(timer);
    await repo.release(org, token).catch(() => {});
  }
}
