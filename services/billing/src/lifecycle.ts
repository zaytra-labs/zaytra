import type { IAM } from "@zaytra/broker-contracts";
import type { EventOf } from "@zaytra/event-contracts";

export const subscriptions = [
  "organization.activated",
  "organization.ownerChanged",
  "organization.holdChanged",
  "organization.deletionRequested",
  "organization.restored",
  "organization.purged",
  "operations.entitlementsApplied",
] as const;
export type Fact = EventOf<(typeof subscriptions)[number]>;
export interface History {
  requests: Record<string, { cutoff?: string; restore?: string; purged?: string }>;
  generations: number[];
  holds: Partial<Record<"BILLING" | "OPERATOR", { active: boolean; generation: number }>>;
}
export function remember(
  previous: History | null,
  org?: IAM.OrganizationState,
  event?: Fact,
): History {
  const history: History = previous ?? { requests: {}, generations: [], holds: {} };
  const seen = new Set(history.generations);
  function layer(h: { source: "BILLING" | "OPERATOR"; generation: number; active: boolean }) {
    if ((history.holds[h.source]?.generation ?? -1) < h.generation) {
      history.holds[h.source] = { active: h.active, generation: h.generation };
    }
  }
  if (org) {
    org.holds.forEach(layer);
    if (org.deletionRequest) {
      seen.add(org.lifecycleGeneration);
      const r = org.deletionRequest;
      (history.requests[r.requestId] ??= {}).cutoff = r.cutoffAt;
    }
  }
  if (event?.eventType === "organization.holdChanged") {
    layer(event.payload);
  }
  if (event?.eventType === "organization.deletionRequested") {
    seen.add(event.payload.lifecycleGeneration);
    (history.requests[event.payload.requestId] ??= {}).cutoff = event.payload.cutoffAt;
  }
  if (event?.eventType === "organization.restored") {
    seen.add(event.payload.lifecycleGeneration);
    (history.requests[event.payload.requestId] ??= {}).restore = event.payload.restoredAt;
  }
  if (event?.eventType === "organization.purged") {
    seen.add(event.payload.lifecycleGeneration);
    (history.requests[event.payload.requestId] ??= {}).purged = event.payload.purgedAt;
  }
  history.generations = [...seen];
  return history;
}

function instant(value: string) {
  const fraction = (value.match(/\.(\d+)/)?.[1] ?? "").padEnd(6, "0").slice(3, 6);
  return BigInt(Date.parse(value)) * 1000n + BigInt(fraction);
}

export function complete(history: History, org: IAM.OrganizationState) {
  return (
    history.generations.filter((n) => n > 0 && n <= org.lifecycleGeneration).length ===
      org.lifecycleGeneration &&
    !history.generations.some((n) => n > org.lifecycleGeneration) &&
    Object.values(history.requests).every(
      (r) => r.cutoff && (r.restore || r.purged || org.lifecycle !== "ACTIVE"),
    ) &&
    Object.entries(history.holds).every(([source, h]) =>
      org.holds.some((item) => item.source === source && item.generation >= h.generation),
    )
  );
}

export function duringDeletion(history: History, at: string) {
  return Object.values(history.requests).some(
    (r) =>
      r.cutoff &&
      instant(at) >= instant(r.cutoff) &&
      (!r.restore || instant(at) < instant(r.restore)),
  );
}
