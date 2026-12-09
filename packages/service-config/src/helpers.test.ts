import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildDbUrl } from "./helpers.js";

describe("buildDbUrl", () => {
  for (const host of ["localhost", "::1", "[::1]"]) {
    it(`preserves credentials, the DB name and the schema for ${host}`, () => {
      const config = {
        host,
        port: 5432,
        user: "user:@/?#%",
        password: "secret#/%@:?é",
        database: "db/name?#",
        schema: "schema&name=?",
      };
      const url = new URL(buildDbUrl(config));
      assert.equal(decodeURIComponent(url.username), config.user);
      assert.equal(decodeURIComponent(url.password), config.password);
      assert.equal(decodeURIComponent(url.pathname.slice(1)), config.database);
      assert.equal(url.searchParams.get("schema"), config.schema);
      assert.equal(url.hash, "");
    });
  }
});
