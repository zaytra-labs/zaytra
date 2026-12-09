import { randomUUID } from "node:crypto";
import { test, expect } from "../../../fixtures/api.js";
import { session } from "../../../fixtures/session.js";

test("admin-context: confirmed tenant and cache envelope; foreign project rejected", async ({
  request,
  endpoints,
}) => {
  const owner = await session(request, endpoints.gateway);
  const outsider = await session(request, endpoints.gateway);
  const resolve = (token: string) =>
    request.post(`${endpoints.iam}/internal/admin-context/resolve`, {
      headers: { authorization: `Bearer ${endpoints.resolverToken}` },
      data: {
        accessToken: token,
        organizationId: owner.organizationId,
        projectName: owner.project.name,
        requestId: randomUUID(),
      },
    });
  const response = await resolve(owner.token);
  expect(response.status()).toBe(200);
  const envelope = await response.json();
  expect(envelope.result.user.email).toBe(owner.user.email);
  expect(envelope.result.project.name).toBe(owner.project.name);
  expect(envelope.result.isOrganizationOwner).toBe(true);
  expect(envelope.cache).toBeDefined();
  expect(envelope.cache.d).toBeInstanceOf(Array);
  expect(envelope.cache.d.length).toBeLessThanOrEqual(64);
  for (const pair of envelope.cache.d) {
    expect(pair).toEqual([expect.any(String), expect.any(String)]);
  }
  expect(Number.isFinite(envelope.cache.u)).toBe(true);
  // The current resolver marks project action dependencies as incomplete; the gateway does not
  // cache such a response.
  expect(envelope.cache.complete).toBe(false);
  const denied = await resolve(outsider.token);
  expect(denied.status()).toBe(401);
  expect(await denied.json()).toEqual({ code: "ADMIN_CONTEXT_INVALID" });
});
