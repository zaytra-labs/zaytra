import {
  fingerprint,
  key,
  type Entry,
  type Expectation,
  type Issue,
  type Period,
  type Snapshot,
  type Stored,
} from "./model.js";

export function blocking(issues: Issue[]) {
  return issues.some((item) => item.code !== "late");
}

/** Compare identities at each boundary. Never count an unavailable source as an empty one.
 * The private journal is the first durable source for direct HTTP and disclosure records. */
export function reconcile(window: Period, snapshot: Snapshot, stored: Stored[], archived = true) {
  const issues: Issue[] = [...snapshot.unavailable];
  const unavailable = new Set(snapshot.unavailable.map((item) => item.stage));
  const available = (stage: Issue["stage"]) => !unavailable.has(stage);
  const known = new Set<string>();
  if (!archived) {
    issues.push({ stage: "archive", code: "unavailable" });
  }
  const add = (stage: Issue["stage"], code: Issue["code"], id: string) => {
    const signature = [stage, code, id].join("/");
    if (known.has(signature)) {
      return;
    }
    known.add(signature);
    issues.push({ stage, code, id });
  };
  function index<T extends Expectation>(stage: Issue["stage"], rows: T[]) {
    const byId = new Map<string, T>();
    for (const row of rows) {
      const id = key(row);
      const prior = byId.get(id);
      if (prior) {
        add(stage, "duplicate", id);
        if (fingerprint(prior) !== fingerprint(row)) {
          add(stage, "mismatch", id);
        }
      } else {
        byId.set(id, row);
      }
    }
    return byId;
  }
  const owners = index("owner", snapshot.actions);
  const source = index("source", snapshot.publications);
  const audit = index("audit", snapshot.accepted);
  const archive = index(
    "archive",
    stored.map(({ row }) => row),
  );
  const mismatch = (a: Expectation, b: Expectation) =>
    a.source !== b.source || a.occurredAt !== b.occurredAt || (!!a.digest && a.digest !== b.digest);
  for (const [id, action] of owners) {
    const direct = action.kind !== "events";
    if (!available(direct ? "audit" : "source")) {
      continue;
    }
    const fact = direct ? audit.get(id) : source.get(id);
    if (!fact) {
      add("source", "missing", id);
    } else if (mismatch(action, fact)) {
      add("source", "mismatch", id);
    }
    const accepted = audit.get(id);
    if (
      action.application &&
      accepted &&
      (action.application.sequence !== accepted.details.applicationSequence ||
        fingerprint(action.application.positions) !== fingerprint(accepted.details.positions ?? []))
    ) {
      add("audit", "mismatch", id);
    }
  }
  for (const [id, published] of source) {
    if (published.publishedAt >= window.to) {
      add("source", "late", id);
    }
    if (!available("audit")) {
      continue;
    }
    const accepted = audit.get(id);
    if (!accepted) {
      add("audit", "missing", id);
    } else if (mismatch(published, accepted) || accepted.details.sequence !== published.sequence) {
      add("audit", "mismatch", id);
    }
  }
  for (const [id, row] of audit) {
    if (row.recordedAt >= window.to) {
      add("audit", "late", id);
    }
    if (row.kind === "events" && available("source") && !source.has(id)) {
      add("source", "missing", id);
    }
    if (!archived) {
      continue;
    }
    const confirmed = archive.get(id);
    if (!confirmed) {
      add("archive", "missing", id);
    } else if (fingerprint(confirmed) !== fingerprint(row)) {
      add("archive", "mismatch", id);
    }
  }
  for (const id of snapshot.unknown) {
    add("audit", "unknown", id);
  }
  if (available("audit")) {
    for (const id of archive.keys()) {
      if (!audit.has(id)) {
        add("archive", "unexpected", id);
      }
    }
  }
  return issues;
}

export function remaining(accepted: Entry[], stored: Stored[]) {
  const known = new Set(stored.map(({ row }) => key(row)));
  const missing = new Map<string, Entry>();
  for (const row of accepted) {
    const id = key(row);
    if (!known.has(id)) {
      missing.set(id, row);
    }
  }
  return [...missing].sort(([a], [b]) => Number(a > b) - Number(a < b)).map(([, row]) => row);
}
