import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { modalStackRegistry } from "../registry/modal-registry";
import type { IModalStackItem } from "../types";
import { createAdminUrl } from "./admin-url";
import { createModalUrlCodec, readModalProjection, restoreModalEntries } from "./projection";

const codec = createModalUrlCodec({
  schema: z.object({ id: z.string().min(1) }),
  project: (payload) => ({ id: String(payload.entityId ?? "") }),
  restore: ({ id }) => ({ entityId: id }),
});

beforeEach(() => {
  modalStackRegistry.clear();
  for (const type of ["role", "member", "organization", "audit-log"]) {
    modalStackRegistry.register({ type, component: () => null, url: codec });
  }
});

describe("entity admin URL", () => {
  it.each(["role", "member", "organization", "audit-log"])(
    "SC-mup6: shares the first-level %s even when opened without URL projection",
    (type) => {
      const root: IModalStackItem = {
        uuid: "root",
        type,
        payload: { entityId: "gid+/==", onSaved: () => {} },
        url: false,
      };
      const items: IModalStackItem[] = [
        root,
        { uuid: "form", type: "unregistered-form", payload: {}, isDirty: true },
        { uuid: "child", type: "role", payload: { entityId: "other" }, url: true },
      ];
      const original = new URL("https://admin.test/project/roles?filter[status][in]=ACTIVE#table");
      const result = new URL(createAdminUrl(original, items));
      expect(result.search).toBe(
        `?filter[status][in]=ACTIVE&modals[0][type]=${type}&modals[0][id]=gid%2B%2F%3D%3D`,
      );
      expect(result.hash).toBe("#table");
      const restored = restoreModalEntries(readModalProjection(result));
      expect(restored).toHaveLength(1);
      expect(restored[0]).toMatchObject({ type, payload: { entityId: "gid+/==" } });
      expect(root.url).toBe(false);
      expect(items).toHaveLength(3);
      expect(items[1].isDirty).toBe(true);
      expect(original.search).toBe("?filter[status][in]=ACTIVE");
    },
  );

  it("replaces a stale or deeper URL projection with the current runtime root", () => {
    const url = new URL(
      "https://admin.test/roles?q=hello%20world&modals[0][type]=role&modals[0][id]=stale&modals[1][type]=member&modals[1][id]=child",
    );
    const result = createAdminUrl(url, [
      { uuid: "root", type: "organization", payload: { entityId: "new" } },
    ]);
    expect(result).toBe(
      "https://admin.test/roles?q=hello%20world&modals[0][type]=organization&modals[0][id]=new",
    );
  });

  it("SC-mup7: page headers outside modals copy the page without overlay state", () => {
    const url = new URL(
      "https://admin.test/org?sort=-name&modals[0][type]=role&modals[0][id]=other#details",
    );
    expect(createAdminUrl(url, [])).toBe("https://admin.test/org?sort=-name#details");
  });
});
