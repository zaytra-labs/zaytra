import { randomUUID } from "node:crypto";
import { expect, zaytraTest } from "../../fixtures/testing.js";

zaytraTest(
  {
    sc: "SC-zx12",
    aspect: "auth-unauthenticated",
    title: "admin-context resolver: credential is checked before request validation",
  },
  async ({ request, endpoints }) => {
    const response = await request.post(`${endpoints.iam}/internal/admin-context/resolve`, {
      data: {},
    });
    expect(response.status()).toBe(401);
    expect(await response.json()).toEqual({ code: "UNAUTHORIZED" });
  },
);

zaytraTest(
  {
    sc: "SC-zx13",
    aspect: "validation",
    title: "admin-context resolver: invalid payload returns INVALID_REQUEST",
  },
  async ({ request, endpoints }) => {
    const response = await request.post(`${endpoints.iam}/internal/admin-context/resolve`, {
      headers: { authorization: `Bearer ${endpoints.resolverToken}` },
      data: {},
    });
    expect(response.status()).toBe(400);
    expect(await response.json()).toEqual({ code: "INVALID_REQUEST" });
  },
);

zaytraTest(
  {
    sc: "SC-zx14",
    aspect: "auth-unauthenticated",
    title: "admin-context resolver: invalid token returns TOKEN_INVALID",
  },
  async ({ request, endpoints }) => {
    const response = await request.post(`${endpoints.iam}/internal/admin-context/resolve`, {
      headers: { authorization: `Bearer ${endpoints.resolverToken}` },
      data: { accessToken: "invalid", requestId: randomUUID() },
    });
    expect(response.status()).toBe(401);
    expect(await response.json()).toEqual({ code: "TOKEN_INVALID" });
  },
);
