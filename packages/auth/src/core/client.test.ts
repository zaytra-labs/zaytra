import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthClient } from "./client.js";
import { AuthError } from "./protocol.js";

const login = (token = "first", loginId = "owner") => ({
  accessToken: token,
  loginId,
  expiresAt: Date.now() + 300000,
});
const problem = (code: string, status: number) =>
  Response.json({ code }, { status, headers: { "retry-after": "7" } });
const paths = (fetch: ReturnType<typeof vi.fn>) => fetch.mock.calls.map(([url]) => url);

function client() {
  const fetch = vi.fn<typeof globalThis.fetch>();
  // These tests cover the session; the userinfo route has its own tests.
  const session = new AuthClient({ basePath: "/api/auth", loadUser: false, fetch });
  const clear = vi.fn(async () => {});
  session.onLoginChange(clear);
  return { session, fetch, clear };
}

async function active() {
  const context = client();
  context.fetch.mockResolvedValueOnce(Response.json(login()));
  await context.session.restore();
  context.fetch.mockClear();
  context.clear.mockClear();
  return context;
}
afterEach(() => vi.unstubAllGlobals());

describe("page-scoped authorization", () => {
  it("SC-a5p3 uses a new login while its caches clear instead of rotating it again", async () => {
    const { session, fetch } = client();
    const tokens: string[] = [];
    session.onLoginChange(async () => {
      await session.restore();
      tokens.push((await session.authorize()).accessToken);
    });
    fetch.mockResolvedValueOnce(Response.json({ status: "completed", ...login("fresh") }));
    await session.step("attempt", {
      kind: "password/sign-in",
      email: "ann@example.test",
      password: "correct-password-1",
    });
    expect(tokens).toEqual(["fresh"]);
    expect(paths(fetch)).toEqual(["/api/auth/step"]);
  });

  it("SC-a5p3 shares the mount exchange with requests and ignores a delayed expiry for the previous token", async () => {
    const { session, fetch } = client();
    const pending = Promise.withResolvers<Response>();
    fetch.mockReturnValueOnce(pending.promise);
    const mount = session.restore();
    const first = session.authorize(session.signal);
    const second = session.authorize(session.signal);
    expect(fetch).toHaveBeenCalledTimes(1);
    pending.resolve(Response.json(login()));
    const [, a, b] = await Promise.all([mount, first, second]);
    expect(a).toBe(b);
    fetch.mockResolvedValueOnce(Response.json(login("next")));
    const refreshed = await session.authorize(session.signal, "first");
    expect(await session.authorize(session.signal, "first")).toBe(refreshed);
    expect(refreshed.accessToken).toBe("next");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each([429, 503])(
    "SC-a5p3 waits for user recovery after %i and respects retry information",
    async (status) => {
      const { session, fetch } = await active();
      const code = status === 429 ? "RATE_LIMITED" : "AUTH_UNAVAILABLE";
      fetch.mockResolvedValueOnce(problem(code, status));
      await expect(session.authorize(session.signal, "first")).rejects.toMatchObject({
        code,
        retryAfter: 7,
      });
      await expect(session.authorize(session.signal)).rejects.toMatchObject({ code });
      expect(fetch).toHaveBeenCalledTimes(1);
      fetch.mockResolvedValueOnce(Response.json(login("again")));
      await session.restore();
      expect((await session.authorize(session.signal)).accessToken).toBe("again");
    },
  );

  it("SC-a5p3 never automatically repeats a lost response and accepts a final invalid grant", async () => {
    const { session, fetch, clear } = await active();
    fetch.mockRejectedValueOnce(new TypeError("disconnected"));
    await expect(session.authorize(session.signal, "first")).rejects.toMatchObject({
      code: "AUTH_UNAVAILABLE",
    });
    await expect(session.account("sessions")).rejects.toMatchObject({
      code: "AUTH_UNAVAILABLE",
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    fetch.mockResolvedValueOnce(problem("SIGN_IN_REQUIRED", 401));
    await session.restore();
    expect(clear).toHaveBeenCalledTimes(1);
    expect(session.getSnapshot().status).toBe("signed-out");
  });

  it("SC-a5p3 clears old work on a changed cookie without replaying the account command", async () => {
    const { session, fetch, clear } = await active();
    const previous = session.signal;
    fetch
      .mockResolvedValueOnce(problem("LOGIN_CHANGED", 409))
      .mockResolvedValueOnce(Response.json(login("new", "other")));
    await expect(session.account("sessions/revoke", { sessionId: "old" })).rejects.toMatchObject({
      code: "LOGIN_CHANGED",
    });
    expect(paths(fetch)).toEqual(["/api/auth/account/sessions/revoke", "/api/auth/refresh"]);
    expect(previous.aborted).toBe(true);
    expect(session.getSnapshot()).toMatchObject({ status: "signed-in", notice: "scope-reset" });
    expect((await session.authorize(session.signal)).loginId).toBe("other");
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it("SC-a5p4 suppresses stale work, waits for rotation and signs out with the latest cookie", async () => {
    const { session, fetch, clear } = await active();
    const pending = Promise.withResolvers<Response>();
    const previous = session.signal;
    fetch
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(Response.json({ status: "logged_out" }));
    const refresh = session.authorize(session.signal, "first");
    const exit = session.signOut();
    expect(session.signOut()).toBe(exit);
    expect(previous.aborted).toBe(true);
    await expect(session.authorize(previous)).rejects.toMatchObject({ code: "LOGIN_CHANGED" });
    expect(fetch).toHaveBeenCalledTimes(1);
    pending.resolve(Response.json(login("rotated")));
    await expect(refresh).rejects.toMatchObject({ code: "LOGIN_CHANGED" });
    await exit;
    expect(paths(fetch)).toEqual(["/api/auth/refresh", "/api/auth/logout"]);
    expect(clear).toHaveBeenCalledTimes(1);
    expect(session.getSnapshot()).toMatchObject({ status: "signed-out", notice: "signed-out" });
    // Another tab signs in; a late failure of the old login must not end the new one.
    fetch.mockResolvedValueOnce(Response.json(login("replacement", "other")));
    await session.restore({ force: true });
    await session.handleError(new AuthError("GRANT_REVOKED", 401), previous);
    expect((await session.authorize(session.signal)).loginId).toBe("other");
  });

  it("SC-a5p4 never carries a delayed command into another login by the same owner", async () => {
    const { session, fetch } = await active();
    const previous = session.signal;
    const started = Promise.withResolvers<void>();
    const pending = Promise.withResolvers<Response>();
    fetch
      .mockImplementationOnce(() => {
        started.resolve();
        return pending.promise;
      })
      .mockResolvedValueOnce(Response.json({ status: "logged_out" }))
      .mockResolvedValueOnce(Response.json(login("fresh", "second-login")));
    const command = session.account("sessions/revoke", { sessionId: "previous-device" });
    await started.promise;
    await session.signOut();
    await session.restore({ force: true });
    pending.resolve(problem("TOKEN_EXPIRED", 401));
    await expect(command).rejects.toMatchObject({ code: "LOGIN_CHANGED" });
    expect(previous.aborted).toBe(true);
    expect((await session.authorize(session.signal)).accessToken).toBe("fresh");
    expect(paths(fetch)).toEqual([
      "/api/auth/account/sessions/revoke",
      "/api/auth/logout",
      "/api/auth/refresh",
    ]);
  });

  it("SC-a5p4 renews at most once and waits for a new decision after a stale revoke-all", async () => {
    const { session, fetch } = await active();
    fetch
      .mockResolvedValueOnce(problem("TOKEN_EXPIRED", 401))
      .mockResolvedValueOnce(Response.json(login("next")))
      .mockResolvedValueOnce(problem("REAUTHENTICATION_REQUIRED", 403));
    const all = session.signOut({ everywhere: true });
    expect(session.signOut({ everywhere: true })).toBe(all);
    await expect(all).rejects.toMatchObject({ code: "REAUTHENTICATION_REQUIRED" });
    expect(session.getSnapshot().status).toBe("signed-in");
    expect(paths(fetch)).toEqual([
      "/api/auth/account/sessions/revoke-all",
      "/api/auth/refresh",
      "/api/auth/account/sessions/revoke-all",
    ]);
    expect(new Headers(fetch.mock.calls[2]![1]?.headers).get("authorization")).toBe("Bearer next");
    fetch.mockResolvedValueOnce(Response.json({ status: "logged_out" }));
    await session.signOut();
    expect(session.getSnapshot().status).toBe("signed-out");
  });

  it.each([true, false])(
    "SC-a5p4 reports uncertain logout and clears local state, everywhere=%s",
    async (everywhere) => {
      const { session, fetch, clear } = await active();
      fetch
        .mockRejectedValueOnce(new TypeError("disconnected"))
        .mockResolvedValueOnce(Response.json({ status: "cleared" }));
      await session.signOut({ everywhere });
      await vi.waitFor(() => expect(fetch.mock.calls[1]?.[0]).toBe("/api/auth/discard"));
      expect(session.getSnapshot()).toMatchObject({
        status: "signed-out",
        error: { code: "LOGOUT_UNCONFIRMED" },
      });
      expect(clear).toHaveBeenCalledTimes(1);
    },
  );

  it("SC-a5p4 leaves the login intact when renewal fails before revoke-all", async () => {
    const { session, fetch, clear } = await active();
    fetch
      .mockResolvedValueOnce(problem("TOKEN_EXPIRED", 401))
      .mockResolvedValueOnce(problem("AUTH_UNAVAILABLE", 503));
    await expect(session.signOut({ everywhere: true })).rejects.toMatchObject({
      code: "AUTH_UNAVAILABLE",
    });
    expect(session.getSnapshot().status).toBe("blocked");
    expect(clear).not.toHaveBeenCalled();
  });

  it("SC-a5p5 SC-ea77 checks the login after a password reset in the same browser", async () => {
    const { session, fetch } = await active();
    fetch
      .mockResolvedValueOnce(Response.json({ status: "password_reset" }))
      .mockResolvedValueOnce(problem("SIGN_IN_REQUIRED", 401));
    await session.resetPassword("a-new-password-1");
    await vi.waitFor(() => expect(session.getSnapshot().status).toBe("signed-out"));
    expect(paths(fetch)).toEqual(["/api/auth/reset", "/api/auth/refresh"]);
  });

  it.each([
    ["two-factor/confirm", { code: "123456" }],
    ["two-factor/disable", { password: "secret-password" }],
  ] as const)("SC-ea79 ends the local login after %s", async (action, input) => {
    const { session, fetch } = await active();
    fetch.mockResolvedValueOnce(
      Response.json({ status: action.endsWith("confirm") ? "factor_enabled" : "factor_disabled" }),
    );
    await session.account(action, input as never);
    expect(session.getSnapshot()).toMatchObject({ status: "signed-out", notice: "signed-out" });
    fetch.mockResolvedValueOnce(Response.json(login("again", "second")));
    await session.restore({ force: true });
    fetch.mockRejectedValueOnce(new TypeError("disconnected"));
    await expect(session.account(action, input as never)).rejects.toMatchObject({
      code: "LOGOUT_UNCONFIRMED",
    });
    expect(session.getSnapshot()).toMatchObject({
      status: "signed-out",
      error: { code: "LOGOUT_UNCONFIRMED" },
    });
  });

  it("SC-ea73 keeps a reverified login when a rotation of the old one fails late", async () => {
    const { session, fetch } = await active();
    const pending = Promise.withResolvers<Response>();
    fetch
      .mockResolvedValueOnce(Response.json({ attemptId: "r".repeat(43) }))
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(Response.json({ status: "completed", ...login("new", "second") }));
    const attemptId = await session.start({ channel: "reverification" });
    const rotation = session.authorize(session.signal, "first");
    await session.step(attemptId, { kind: "password/sign-in", email: "a@b.c", password: "x" });
    pending.resolve(problem("SIGN_IN_REQUIRED", 401));
    await expect(rotation).rejects.toMatchObject({ code: "LOGIN_CHANGED" });
    expect(session.getSnapshot().status).toBe("signed-in");
    expect((await session.authorize(session.signal)).accessToken).toBe("new");
  });
});

describe("tabs", () => {
  it("SC-ea73 adopts a reverification of another tab without resetting this one", async () => {
    vi.stubGlobal("window", globalThis);
    const tab = async () => {
      const context = await active();
      context.session.connect();
      return context;
    };
    const a = await tab();
    const b = await tab();
    const c = await tab();
    const before = b.session.getSnapshot();
    a.fetch
      .mockResolvedValueOnce(Response.json({ attemptId: "r".repeat(43) }))
      .mockResolvedValueOnce(Response.json({ status: "completed", ...login("new", "second") }));
    b.fetch.mockResolvedValueOnce(Response.json(login("new", "second")));
    c.fetch.mockResolvedValueOnce(Response.json(login("new", "second")));
    const attemptId = await a.session.start({ channel: "reverification" });
    await a.session.step(attemptId, { kind: "password/sign-in", email: "a@b.c", password: "x" });
    await vi.waitFor(async () =>
      expect((await b.session.authorize(b.session.signal)).loginId).toBe("second"),
    );
    expect(b.session.getSnapshot()).toMatchObject({
      status: "signed-in",
      generation: before.generation,
      notice: null,
    });
    expect(b.clear).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(c.fetch).toHaveBeenCalled());
    expect(c.session.getSnapshot().status).toBe("signed-in");
  });
});
