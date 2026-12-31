import { randomUUID } from "node:crypto";
import { expect, it } from "@jest/globals";
import { TransactionManager } from "@zaytra/service-runtime";
import { drizzle } from "drizzle-orm/node-postgres";
import { Client } from "pg";
import type { Database } from "../infrastructure/db/database.js";
import { ProjectRepository } from "../repositories/project/ProjectRepository.js";

const id = "018f8f6d-7980-7000-9000-000000000011";
const organizationId = randomUUID();
const name = "test-shop";
function lookup(...responses: string[][][]) {
  const client = Object.assign(new Client(), {
    async query() {
      const rows = responses.shift();
      if (!rows) {
        throw new Error("Unexpected project read");
      }
      return { rows };
    },
  });
  const db = drizzle(client) as Database;
  return { repository: new ProjectRepository(db, new TransactionManager(db)) };
}

it("SC-w3e8 rejects an identity renamed between the key and identity reads", async () => {
  const { repository } = lookup(
    [[id, organizationId]],
    [[id, organizationId, "renamed", "New name"]],
  );
  await expect(repository.findByName(name)).resolves.toBeNull();
});
