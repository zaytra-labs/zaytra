import { ApolloClient, ApolloLink, InMemoryCache, gql } from "@apollo/client";
import UploadHttpLink from "apollo-upload-client/UploadHttpLink.mjs";
import { firstValueFrom } from "rxjs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthClient } from "@zaytra/auth";
import { createAuthLink } from "./auth-link";

const login = (token = "first", loginId = "owner") =>
  Response.json({
    accessToken: token,
    loginId,
    expiresAt: Date.now() + 300000,
  });
const write = gql`
  mutation Write {
    save
  }
`;
const upload = gql`
  mutation Upload($file: Upload!) {
    save(file: $file)
  }
`;
const failure = (status: number, code: string, preExecution = false, data: unknown = null) =>
  Response.json(
    { data, errors: [{ message: code, extensions: { code } }] },
    {
      status,
      headers: {
        "retry-after": "9",
        ...(preExecution ? { "x-zaytra-execution": "rejected" } : {}),
      },
    },
  );
const success = () => Response.json({ data: { save: true } });
async function fixture() {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(login());
  // The link is under test: Admin reads the user through GraphQL, not the userinfo route.
  const session = new AuthClient({ basePath: "/api/auth", loadUser: false });
  const clear = vi.fn(async () => {});
  session.onLoginChange(clear);
  session.connect();
  vi.stubGlobal("fetch", fetch);
  await session.restore();
  fetch.mockClear();
  // The first restore starts the login; count only the changes that the tests cause.
  clear.mockClear();
  const link = ApolloLink.from([
    createAuthLink(
      () => ({ "x-organization-id": "organization", "x-project-name": "project" }),
      session,
    ),
    new UploadHttpLink({ uri: "/graphql", credentials: "omit" }) as unknown as ApolloLink,
  ]);
  const client = new ApolloClient({ cache: new InMemoryCache(), link });
  function send(file?: File, withoutSelection = false) {
    return firstValueFrom(
      ApolloLink.execute(
        link,
        {
          query: file ? upload : write,
          variables: file ? { file } : {},
          context: {
            withoutSelection,
            headers: {
              "X-Project-Name": "obsolete",
              "X-Organization-Id": "obsolete",
              Authorization: "obsolete",
            },
          },
        },
        { client },
      ),
    );
  }
  const headers = (index: number) => new Headers(fetch.mock.calls[index][1]?.headers);
  const paths = () => fetch.mock.calls.map(([url]) => url);
  return { session, fetch, send, headers, paths, clear };
}
afterEach(() => vi.unstubAllGlobals());

describe("Apollo and multipart authorization", () => {
  it("SC-a5p3 sends a context-free request even with stale explicit selection headers", async () => {
    const { fetch, send, headers } = await fixture();
    fetch.mockResolvedValueOnce(success());
    await send(undefined, true);
    expect(headers(0).get("authorization")).toBe("Bearer first");
    expect(headers(0).has("x-project-name")).toBe(false);
    expect(headers(0).has("x-organization-id")).toBe(false);
    expect(fetch.mock.calls[0][1]?.credentials).toBe("omit");
  });
  it("SC-a5p3 shares one exchange across a JSON mutation and a concurrent upload", async () => {
    const { fetch, send, headers, paths } = await fixture();
    const responses = Promise.withResolvers<Response>();
    fetch
      .mockResolvedValueOnce(failure(401, "TOKEN_EXPIRED", true))
      .mockResolvedValueOnce(failure(401, "TOKEN_EXPIRED", true))
      .mockReturnValueOnce(responses.promise)
      .mockResolvedValueOnce(success())
      .mockResolvedValueOnce(success());
    const jobs = Promise.all([send(), send(new File(["example"], "document.txt"))]);
    await vi.waitFor(() => expect(paths()).toEqual(["/graphql", "/graphql", "/api/auth/refresh"]));
    responses.resolve(login("new"));
    expect((await jobs).map((result) => result.data)).toEqual([{ save: true }, { save: true }]);
    expect(paths()).toEqual(["/graphql", "/graphql", "/api/auth/refresh", "/graphql", "/graphql"]);
    for (const i of [3, 4]) {
      expect(headers(i).get("authorization")).toBe("Bearer new");
      expect(headers(i).get("x-organization-id")).toBe("organization");
      expect(headers(i).get("x-project-name")).toBe("project");
    }
    expect(fetch.mock.calls.filter(([, init]) => init?.body instanceof FormData)).toHaveLength(2);
  });
  it("SC-a5p3 caps even confirmed pre-execution failures at one retry", async () => {
    const { fetch, send, paths } = await fixture();
    fetch
      .mockResolvedValueOnce(failure(401, "TOKEN_EXPIRED", true))
      .mockResolvedValueOnce(login("new"))
      .mockResolvedValueOnce(failure(401, "TOKEN_EXPIRED", true));
    await expect(send()).rejects.toMatchObject({ code: "TOKEN_EXPIRED" });
    expect(paths()).toEqual(["/graphql", "/api/auth/refresh", "/graphql"]);
  });
  it.each([200, 401])(
    "SC-a5p3 does not replay a possibly executed mutation after HTTP %i",
    async (status) => {
      const { fetch, send, paths } = await fixture();
      fetch
        .mockResolvedValueOnce(
          failure(status, "TOKEN_EXPIRED", false, status === 200 ? { save: true } : null),
        )
        .mockResolvedValueOnce(login("new"));
      if (status === 200) {
        expect((await send()).data).toEqual({ save: true });
      } else {
        await expect(send()).rejects.toMatchObject({ code: "TOKEN_EXPIRED" });
      }
      expect(paths()).toEqual(["/graphql", "/api/auth/refresh"]);
    },
  );
  it("SC-a5p3 aborts a pending write when the replacement token belongs to a different session", async () => {
    const { session, fetch, send, paths, clear } = await fixture();
    fetch
      .mockResolvedValueOnce(failure(401, "TOKEN_EXPIRED", true))
      .mockResolvedValueOnce(login("new", "other"));
    await expect(send()).rejects.toMatchObject({ code: "LOGIN_CHANGED" });
    await vi.waitFor(() =>
      expect(session.getSnapshot()).toMatchObject({ status: "signed-in", notice: "scope-reset" }),
    );
    expect(paths()).toEqual(["/graphql", "/api/auth/refresh"]);
    expect(clear).toHaveBeenCalledTimes(1);
  });
  it.each(["GRANT_REVOKED", "SESSION_INVALID"])(
    "SC-a5p3 discards a closed login on %s without refresh",
    async (code) => {
      const { session, fetch, send, paths, clear } = await fixture();
      fetch
        .mockResolvedValueOnce(failure(401, code, true))
        .mockResolvedValueOnce(Response.json({ status: "cleared" }));
      await expect(send()).rejects.toBeDefined();
      await vi.waitFor(() => expect(session.getSnapshot().status).toBe("signed-out"));
      await vi.waitFor(() => expect(paths()).toEqual(["/graphql", "/api/auth/discard"]));
      expect(clear).toHaveBeenCalledTimes(1);
    },
  );
  it("SC-a5p3 retains the cookie after an invalid bearer and stops sending it", async () => {
    const { session, fetch, send, paths } = await fixture();
    fetch.mockResolvedValueOnce(failure(401, "TOKEN_INVALID", true));
    await expect(send()).rejects.toMatchObject({ code: "TOKEN_INVALID" });
    await expect(send()).rejects.toMatchObject({ code: "TOKEN_INVALID" });
    expect(paths()).toEqual(["/graphql"]);
    expect(session.getSnapshot().status).toBe("blocked");
  });
  it("SC-a5p3 compares the previous login on manual retry after an invalid bearer", async () => {
    const { session, fetch, send, paths, clear, headers } = await fixture();
    const before = session.getSnapshot();
    const oldSignal = session.signal;
    fetch
      .mockResolvedValueOnce(failure(401, "TOKEN_INVALID", true))
      .mockResolvedValueOnce(login("replacement", "new-session"));
    await expect(send()).rejects.toMatchObject({ code: "TOKEN_INVALID" });
    expect(paths()).toEqual(["/graphql"]);
    expect(clear).not.toHaveBeenCalled();
    await session.restore({ force: true });
    expect(oldSignal.aborted).toBe(true);
    expect(session.getSnapshot()).toMatchObject({
      status: "signed-in",
      notice: "scope-reset",
      generation: before.generation + 1,
    });
    expect(clear).toHaveBeenCalledTimes(1);
    expect(paths()).toEqual(["/graphql", "/api/auth/refresh"]);
    fetch.mockResolvedValueOnce(success());
    await send();
    expect(headers(2).get("authorization")).toBe("Bearer replacement");
    expect(headers(2).has("x-organization-id")).toBe(false);
    expect(headers(2).has("x-project-name")).toBe(false);
  });
  it.each(["ADMIN_CONTEXT_SCOPE_INVALID", "TENANT_SUSPENDED"] as const)(
    "SC-a5p3 SC-tl12 drops the %s selection without losing the account or repeating the request",
    async (code) => {
      const { session, fetch, send, paths, clear } = await fixture();
      fetch.mockResolvedValueOnce(failure(403, code, true));
      await expect(send()).rejects.toBeDefined();
      expect(session.getSnapshot()).toMatchObject({
        status: "signed-in",
        notice: "scope-reset",
        error: { code },
      });
      expect(clear).toHaveBeenCalledTimes(1);
      expect(paths()).toEqual(["/graphql"]);
    },
  );
  it.each([
    [403, "FORBIDDEN"],
    [429, "RATE_LIMITED"],
    [503, "AUTH_UNAVAILABLE"],
  ] as const)("SC-a5p3 preserves the active selection on %i %s", async (status, code) => {
    const { session, fetch, send, paths, clear } = await fixture();
    fetch.mockResolvedValueOnce(failure(status, code, true));
    await expect(send()).rejects.toMatchObject({ code, retryAfter: 9 });
    expect(session.getSnapshot().status).toBe("signed-in");
    expect(session.getSnapshot().notice).toBeNull();
    expect(clear).not.toHaveBeenCalled();
    expect(paths()).toEqual(["/graphql"]);
  });
});
