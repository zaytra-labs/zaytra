const objects = ["change", "job", "input", "result", "payload", "request"];
const counts = ["items", "operations", "projects", "userErrors", "changes", "applications"];
const numbers = ["generation", "lifecycleGeneration", "revision", "scheduleGeneration", "attempt"];
const flags = ["active", "applied", "success", "changed", "effectiveSuspended", "maintenance"];
const enums = new Set([
  "ACTIVE",
  "INACTIVE",
  "PENDING_DELETION",
  "SUSPENDED",
  "PURGING",
  "PURGED",
  "OPERATOR",
  "BILLING",
  "OPEN",
  "INVITE_ONLY",
  "CLOSED",
  "claim",
  "release",
  "finish",
  "setHold",
  "clearHold",
  "delete",
  "restore",
]);
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && !!value && !Array.isArray(value);
}

// A closed projection. Never enumerate unknown property names, revive custom
// serializers, traverse credentials, or echo arbitrary strings and error text.
function project(value: unknown, depth: number): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  if (!record(value)) {
    return { redacted: true };
  }
  for (const key of flags) {
    if (typeof value[key] === "boolean") {
      safe[key] = value[key];
    }
  }
  for (const key of numbers) {
    if (Number.isSafeInteger(value[key])) {
      safe[key] = value[key];
    }
  }
  for (const key of ["phase", "state", "status", "kind", "source", "registration"]) {
    const item = value[key];
    if (typeof item === "string" && enums.has(item)) {
      safe[key] = item;
    }
  }
  for (const key of counts) {
    if (Array.isArray(value[key])) {
      safe[key + "Count"] = value[key].length;
    }
  }
  if (depth > 0) {
    for (const key of objects) {
      if (record(value[key])) {
        safe[key] = project(value[key], depth - 1);
      }
    }
  }
  return { ...safe, redacted: true };
}

export function projectPayload(raw: string | null, input: boolean) {
  if (raw === null) {
    return null;
  }
  try {
    let value: unknown = JSON.parse(raw);
    if (record(value) && value.__dbos_serializer === "superjson") {
      value = value.json;
    }
    if (input) {
      if (record(value) && Array.isArray(value.positionalArgs)) {
        value = value.positionalArgs;
      }
      // Only the first argument is business input. Other positions carry
      // the execution context and admission proof.
      value = Array.isArray(value) ? value[0] : undefined;
    }
    return JSON.stringify(project(value, 3));
  } catch {
    return JSON.stringify({ redacted: true });
  }
}
