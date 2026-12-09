import { expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { tasks, translations } from "./test/setup.js";

it("recognizes descriptors across independently loaded entrypoint modules", async () => {
  // resetModules models separate bundles with their own module instances.
  const first = await import("../index.js");
  const root = first.createQuery(tasks);
  const child = first.createQuery(translations);
  const descriptor = child.subquery({
    select: "entityId",
    correlate: { entityId: root.ref("id") },
  });
  vi.resetModules();
  const relay = await import("../relay/index.js");
  const query = relay
    .createRelayQuery(root)
    .getSql({ first: 1, where: { id: { _in: descriptor } } });
  const rendered = new PgDialect().sqlToQuery(query.sql as SQL);
  expect(rendered.sql).toContain('"sq1_t0_translations"."entity_id" = "t0_tasks"."id"');
});
