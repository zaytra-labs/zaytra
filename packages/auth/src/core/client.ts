import {
  AuthError,
  isAuthErrorCode,
  type AuthErrorCode,
  type AccountAction,
  type AccountActions,
  type AuthConfiguration,
  type Authorization,
  type LoginResult,
  type LoginStep,
  type StartAttempt,
  type User,
} from "./protocol.js";

/**
 * `loading`: restoring or replacing a login. `signed-in`: an access token and the user are known.
 * `signed-out`: nobody is signed in. `blocked`: the session state is unknown (for example a refresh
 * timed out and may already have spent the refresh token) and only the user can retry.
 */
export type AuthStatus = "loading" | "signed-in" | "signed-out" | "blocked";

/**
 * Why the client last replaced the login, for navigation: `signed-out` after an explicit sign-out,
 * `scope-reset` when a resource server rejected the selected tenant or scope, or after another
 * login took over. The application acknowledges it with `AuthClient.acknowledge()`.
 */
export type AuthNotice = "signed-out" | "scope-reset";

export interface AuthSnapshot {
  status: AuthStatus;
  /** Increases with every login change. Key per-login state (queries, caches) on it. */
  generation: number;
  user: User | null;
  /** The last problem to show to the user. */
  error: AuthError | null;
  notice: AuthNotice | null;
}

export interface AuthClientOptions {
  /** Path of the auth route handler. Default `/api/auth`. */
  basePath?: string;
  /** Custom fetch, for tests. */
  fetch?: typeof fetch;
  /** Load the user from IAM userinfo after sign-in. Default `true`. */
  loadUser?: boolean;
}

const initial: AuthSnapshot = {
  status: "loading",
  generation: 0,
  user: null,
  error: null,
  notice: null,
};
const changed = () => new AuthError("LOGIN_CHANGED", 409);
/** Account actions after which IAM has ended every session of the user, this one included. */
const SIGN_OUT_PATHS = new Set([
  "account/sessions/revoke-all",
  "account/two-factor/confirm",
  "account/two-factor/disable",
]);
/** Account actions that end every session of the user, this page included. */
const SIGN_OUT_ACTIONS = new Set<AccountAction>([
  "sessions/revoke-all",
  "two-factor/confirm",
  "two-factor/disable",
]);

export function asAuthError(error: unknown) {
  return error instanceof AuthError ? error : new AuthError("AUTH_UNAVAILABLE", 503);
}

type Message =
  | { type: "retired"; loginId: string }
  | { type: "signed-in"; loginId: string }
  | { type: "replaced"; from: string; to: string };

/**
 * The browser side of a session, the equivalent of Clerk's `clerk-js` instance.
 *
 * The access token lives only in this object; the refresh token stays in an HttpOnly cookie that
 * only the route handler can read. Every login has its own `signal`: replacing the login aborts the
 * work of the previous one, so a late response can never populate the state of a new login. All
 * callers on a page share one refresh; tabs serialize rotations with a Web Lock and tell each other
 * which login they retired, without credentials.
 */
export class AuthClient {
  readonly basePath: string;
  private readonly fetcher: typeof fetch;
  private readonly loadsUser: boolean;
  private access?: Authorization;
  private loginId?: string;
  private view: AuthSnapshot = initial;
  private lifetime = new AbortController();
  private readonly listeners = new Set<() => void>();
  private readonly loginChangeHandlers = new Set<() => unknown>();
  private channel?: BroadcastChannel;
  private refreshTask?: Promise<Authorization>;
  private logoutTask?: Promise<void>;
  private revokeAllTask?: Promise<void>;
  private clearing?: Promise<unknown>;
  private configurationTask?: Promise<AuthConfiguration>;
  private reverifier?: () => Promise<void>;
  /** A reverification in another tab: the login this page may adopt in place. */
  private replacement?: { from: string; to: string };

  constructor(options: AuthClientOptions = {}) {
    this.basePath = (options.basePath ?? "/api/auth").replace(/\/+$/u, "");
    this.fetcher = options.fetch ?? ((...args) => globalThis.fetch(...args));
    this.loadsUser = options.loadUser ?? true;
  }

  // --- state ---------------------------------------------------------------------------------

  getSnapshot = () => this.view;
  getServerSnapshot = () => initial;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** The abort signal of the current login. Pass it to requests made on its behalf. */
  get signal() {
    return this.lifetime.signal;
  }

  /**
   * Run `handler` before a new login becomes visible, for example to clear an API cache. The
   * client waits for the returned promise. Returns the unsubscribe function.
   */
  onLoginChange(handler: () => unknown) {
    this.loginChangeHandlers.add(handler);
    return () => {
      this.loginChangeHandlers.delete(handler);
    };
  }

  private publish(next: Partial<AuthSnapshot>) {
    this.view = { ...this.view, ...next };
    for (const listener of this.listeners) {
      listener();
    }
  }

  /**
   * Called when IAM requires a recent sign-in for an account action: it should let the user sign
   * in again (the React provider opens its reverification dialog) and resolve once that worked.
   * The action then fails with `REVERIFIED`, so that the user repeats it. Returns the unregister
   * function.
   */
  setReverificationHandler(handler: () => Promise<void>) {
    this.reverifier = handler;
    return () => {
      if (this.reverifier === handler) {
        this.reverifier = undefined;
      }
    };
  }

  /**
   * Let the user sign in again now, for example after a GraphQL API answered
   * `REAUTHENTICATION_REQUIRED`. Resolves once the reverification worked; the caller then repeats
   * the action. Fails with `REAUTHENTICATION_REQUIRED` when no handler is registered.
   */
  async reverify() {
    if (!this.reverifier) {
      throw new AuthError("REAUTHENTICATION_REQUIRED", 403);
    }
    await this.reverifier();
    if (this.view.error?.code === "REAUTHENTICATION_REQUIRED") {
      this.publish({ error: null });
    }
  }

  /** Clear the shown error. */
  dismiss = () => this.publish({ error: null });
  /** The application handled the notice (for example it navigated). */
  acknowledge = () => this.publish({ notice: null });
  /** Show an error that a component or an API client caught. */
  notify = (error: AuthError) => this.publish({ error });

  /** Listen to the other tabs of this origin. Returns the cleanup function. */
  connect() {
    if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") {
      return () => {};
    }
    const channel = new BroadcastChannel("zaytra-auth:" + this.basePath);
    channel.addEventListener("message", ({ data }: MessageEvent<Message>) => {
      if (this.logoutTask) {
        return;
      }
      if (data?.type === "retired" && this.loginId === data.loginId) {
        void this.replace(undefined, undefined, null, false).catch(() => undefined);
      } else if (data?.type === "replaced" && this.loginId === data.from) {
        // The same user signed in again in another tab: adopt the new session in place, after a
        // rotation of the old login that may still be in flight.
        this.replacement = { from: data.from, to: data.to };
        const pending = this.refreshTask?.catch(() => undefined) ?? Promise.resolve();
        void pending.then(() => {
          this.access = undefined;
          return this.refresh().catch(() => undefined);
        });
      } else if (data?.type === "signed-in" && this.view.status === "signed-out") {
        void this.restore({ force: true }).catch(() => undefined);
      }
    });
    this.channel = channel;
    return () => {
      channel.close();
      if (this.channel === channel) {
        this.channel = undefined;
      }
    };
  }

  private broadcast(message: Message) {
    this.channel?.postMessage(message);
  }

  /** Make `access` (or nobody) the login of this page. */
  private async replace(
    access?: Authorization,
    error?: AuthError,
    notice: AuthNotice | null = null,
    notifyTabs = true,
  ) {
    if (notifyTabs && this.loginId && this.loginId !== access?.loginId) {
      this.broadcast({ type: "retired", loginId: this.loginId });
    }
    this.lifetime.abort();
    this.lifetime = new AbortController();
    const signal = this.lifetime.signal;
    const generation = this.view.generation + 1;
    // Known before anyone hears of the change: a request made while the caches clear must use this
    // authorization, not spend another rotation on it.
    this.access = access;
    this.loginId = access?.loginId;
    this.publish({ status: "loading", generation, user: null });
    // A failing handler (for example a cache reset) must not leave the page loading forever.
    await Promise.allSettled([...this.loginChangeHandlers].map(async (handler) => handler()));
    if (generation !== this.view.generation) {
      throw changed();
    }
    if (!access) {
      this.publish({ status: "signed-out", error: error ?? null, notice });
      return;
    }
    const { user, issue } = this.loadsUser
      ? await this.fetchUser(access, signal)
      : { user: null, issue: undefined };
    if (signal.aborted) {
      throw changed();
    }
    this.publish({ status: "signed-in", user, error: error ?? issue ?? null, notice });
  }

  // --- transport -----------------------------------------------------------------------------

  /** One same-origin JSON request to the route handler. */
  async request<T>(
    path: string,
    body: object = {},
    bearer?: string,
    signal?: AbortSignal,
  ): Promise<T> {
    const timeout = AbortSignal.timeout(30000);
    let response: Response;
    try {
      response = await this.fetcher(this.basePath + "/" + path, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        headers: {
          "content-type": "application/json",
          "x-zaytra-auth": "1",
          ...(bearer ? { authorization: "Bearer " + bearer } : {}),
        },
        body: JSON.stringify(body),
        // The rotated cookie must arrive even when the user leaves the page, or the next page
        // spends the old token and IAM ends the session.
        keepalive: path === "refresh",
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
    } catch {
      if (signal?.aborted) {
        throw changed();
      }
      throw new AuthError(
        SIGN_OUT_PATHS.has(path) ? "LOGOUT_UNCONFIRMED" : "AUTH_UNAVAILABLE",
        503,
      );
    }
    const data = (await response.json().catch(() => null)) as { code?: unknown } | null;
    if (!response.ok) {
      const retry = Number(response.headers.get("retry-after"));
      let code: AuthErrorCode = "AUTH_UNAVAILABLE";
      if (isAuthErrorCode(data?.code)) {
        code = data.code;
      } else if (response.status >= 500 && SIGN_OUT_PATHS.has(path)) {
        // A proxy error page says nothing about whether IAM ended the sessions.
        code = "LOGOUT_UNCONFIRMED";
      }
      throw new AuthError(
        code,
        response.status,
        Number.isSafeInteger(retry) && retry > 0 ? retry : undefined,
      );
    }
    return data as T;
  }

  private async fetchUser(
    access: Authorization,
    signal: AbortSignal,
  ): Promise<{ user: User | null; issue?: AuthError }> {
    try {
      return { user: await this.request<User>("user", {}, access.accessToken, signal) };
    } catch (error) {
      if (signal.aborted) {
        throw changed();
      }
      // The profile is a convenience: a session without it still works, and says why.
      return { user: null, issue: asAuthError(error) };
    }
  }

  // --- session -------------------------------------------------------------------------------

  /** Rotate the refresh token. The page shares one flight; tabs take turns. */
  private rotate(signal: AbortSignal): Promise<Authorization> {
    const exchange = () => {
      if (signal.aborted) {
        return Promise.reject(changed());
      }
      return this.request<Authorization>("refresh");
    };
    return typeof navigator !== "undefined" && navigator.locks
      ? (navigator.locks.request(
          "zaytra-auth-refresh:" + this.basePath,
          exchange,
        ) as unknown as Promise<Authorization>)
      : exchange();
  }

  /** Restore the session from the cookie on page load, or retry after `blocked`. */
  restore = async (options: { force?: boolean } = {}) => {
    if (this.logoutTask) {
      return;
    }
    const { status } = this.view;
    // `loading` with an authorization is a login that is being installed.
    const settled =
      status === "signed-in" || status === "signed-out" || (status === "loading" && this.access);
    if (!options.force && settled) {
      return;
    }
    await this.refresh().catch(() => undefined);
  };

  private refresh(observedToken?: string): Promise<Authorization> {
    if (this.logoutTask) {
      return Promise.reject(changed());
    }
    if (this.refreshTask) {
      return this.refreshTask;
    }
    if (observedToken && this.access && observedToken !== this.access.accessToken) {
      return Promise.resolve(this.access);
    }
    const signal = this.signal;
    const previous = this.loginId;
    if (this.view.status === "blocked") {
      this.publish({ status: "loading" });
    }
    // A reverification on this page replaces the login while a rotation of the old one runs:
    // that rotation must not touch the new login.
    const stale = () => this.loginId !== previous;
    const task = this.rotate(signal)
      .then(async (access) => {
        if (signal.aborted || this.logoutTask || stale()) {
          throw changed();
        }
        if (!access?.accessToken || !access.loginId || !Number.isFinite(access.expiresAt)) {
          throw new AuthError("AUTH_UNAVAILABLE", 503);
        }
        const replacement = this.replacement;
        this.replacement = undefined;
        if (previous && replacement?.from === previous && replacement.to === access.loginId) {
          // Another tab reverified the same user: keep the page, its data and its selection.
          this.loginId = access.loginId;
          this.access = access;
          this.publish({ status: "signed-in", error: null });
          return access;
        }
        if (previous !== access.loginId) {
          // First restore, or another tab signed in as someone else. That tab already told the
          // others; announcing the old login again would sign out tabs that still follow it.
          await this.replace(access, undefined, previous ? "scope-reset" : null, false);
          if (previous) {
            throw changed();
          }
          return access;
        }
        this.access = access;
        if (this.view.status !== "signed-in") {
          this.publish({ status: "signed-in", error: null });
        }
        return access;
      })
      .catch(async (error: unknown) => {
        const issue = asAuthError(error);
        if (stale()) {
          throw changed();
        }
        if (!signal.aborted && !this.logoutTask) {
          if (issue.code === "SIGN_IN_REQUIRED") {
            await this.replace();
          } else if (issue.code !== "LOGIN_CHANGED") {
            // A timeout may already have spent the refresh token. Only the user can retry.
            this.publish({ status: "blocked", error: issue });
          }
        }
        throw issue;
      })
      .finally(() => {
        if (this.refreshTask === task) {
          this.refreshTask = undefined;
        }
      });
    this.refreshTask = task;
    return task;
  }

  /**
   * A valid authorization of the current login. Pass the token that a resource server rejected
   * as expired to rotate it once; concurrent callers share the rotation.
   */
  async authorize(signal = this.signal, expiredToken?: string): Promise<Authorization> {
    if (signal.aborted || this.logoutTask) {
      throw changed();
    }
    if (this.view.status === "blocked") {
      throw this.view.error ?? new AuthError("AUTH_UNAVAILABLE", 503);
    }
    if (this.view.status === "signed-out") {
      throw new AuthError("SIGN_IN_REQUIRED", 401);
    }
    const restoring = this.loginId === undefined;
    const access =
      this.refreshTask || !this.access || expiredToken || this.access.expiresAt <= Date.now() + 3000
        ? await this.refresh(expiredToken)
        : this.access;
    // The first restore starts a generation; a caller that waited for it is not stale.
    const restored = restoring && this.loginId === access.loginId;
    if ((signal.aborted && !restored) || this.logoutTask) {
      throw changed();
    }
    return access;
  }

  /** A valid access token for your own API (`Authorization: Bearer`), or `null` when signed out. */
  async getToken(): Promise<string | null> {
    try {
      return (await this.authorize()).accessToken;
    } catch (error) {
      const issue = asAuthError(error);
      if (issue.code === "SIGN_IN_REQUIRED") {
        return null;
      }
      throw issue;
    }
  }

  /** Reload the user from IAM, for example after a profile change. */
  async loadUser(): Promise<User | null> {
    let access = await this.authorize();
    // Taken after the first restore, which starts the generation this call belongs to.
    const signal = this.signal;
    let user: User;
    try {
      user = await this.request<User>("user", {}, access.accessToken, signal);
    } catch (error) {
      if (asAuthError(error).code !== "TOKEN_EXPIRED") {
        throw error;
      }
      access = await this.authorize(signal, access.accessToken);
      user = await this.request<User>("user", {}, access.accessToken, signal);
    }
    if (signal.aborted) {
      throw changed();
    }
    this.publish({ user });
    return user;
  }

  /**
   * Apply an error that a resource server returned for the current login.
   * Revocation ends the login, an invalid token blocks the page until the user retries, a rejected
   * tenant or scope keeps the login and asks the application to reset its selection.
   */
  async handleError(issue: AuthError, signal = this.signal) {
    if (signal.aborted || this.logoutTask) {
      return;
    }
    switch (issue.code) {
      case "SESSION_INVALID":
      case "GRANT_REVOKED": {
        const loginId = this.loginId;
        if (loginId) {
          const clearing = this.discard(loginId);
          await this.replace();
          await clearing;
        }
        break;
      }
      case "SIGN_IN_REQUIRED":
        await this.replace();
        break;
      case "TOKEN_INVALID":
        this.access = undefined;
        this.publish({ status: "blocked", error: issue });
        break;
      case "TENANT_SUSPENDED":
      case "ADMIN_CONTEXT_SCOPE_INVALID":
        await this.replace(this.access, issue, "scope-reset");
        break;
      case "LOGIN_CHANGED":
        // The cookie belongs to another login now. Resolve it without resending the command.
        await this.refresh().catch(() => undefined);
        break;
      default:
        this.notify(issue);
    }
  }

  /** Forget a login whose grant is gone. A delayed Set-Cookie must finish first. */
  private discard(loginId: string) {
    this.clearing = Promise.resolve(this.refreshTask)
      .catch(() => undefined)
      .then(() => this.request("discard", { loginId }))
      .catch(() => undefined);
    return this.clearing;
  }

  // --- sign-in -------------------------------------------------------------------------------

  /** Sign-in methods enabled for this realm, cached for the page lifetime. */
  configuration(): Promise<AuthConfiguration> {
    this.configurationTask ??= this.request<AuthConfiguration>("configuration").catch((error) => {
      this.configurationTask = undefined;
      throw error;
    });
    return this.configurationTask;
  }

  /** Start an attempt. A sign-in waits until a pending refresh or sign-out has settled. */
  async start(attempt: StartAttempt): Promise<string> {
    if (attempt.channel === "headless") {
      await this.refreshTask?.catch(() => undefined);
      await this.logoutTask;
      await this.clearing;
      if (this.view.status === "signed-in") {
        throw changed();
      }
    }
    // A reverification is bound to the signed-in user: the handler reads who that is.
    const bearer =
      attempt.channel === "reverification" ? (await this.authorize()).accessToken : undefined;
    const { attemptId } = await this.request<{ attemptId: string }>("start", attempt, bearer);
    return attemptId;
  }

  /** Run one step of an attempt. A completed sign-in becomes the login of this page. */
  async step(attemptId: string, step: LoginStep): Promise<LoginResult> {
    const signal = this.signal;
    const result = await this.request<LoginResult>("step", { attemptId, step }, undefined, signal);
    if (result.status === "completed") {
      const { status: _, ...access } = result;
      await this.accept(access, signal);
    }
    return result;
  }

  /** Accept a completed sign-in. A reverification keeps the login and swaps its session. */
  private async accept(access: Authorization, signal: AbortSignal) {
    if (signal.aborted) {
      throw changed();
    }
    const previous = this.loginId;
    if (previous && this.view.status === "signed-in") {
      // Reverification: the server already checked that the same user signed in again. A
      // rotation of the old login that is still running is stale now; new callers must not
      // wait for it.
      this.refreshTask = undefined;
      this.access = access;
      this.loginId = access.loginId;
      this.broadcast({ type: "replaced", from: previous, to: access.loginId });
      this.publish({ error: null });
      return;
    }
    await this.replace(access);
    this.broadcast({ type: "signed-in", loginId: access.loginId });
  }

  /** Sign out on this device, or on every device with `everywhere`. */
  signOut(options: { everywhere?: boolean } = {}): Promise<void> {
    if (this.logoutTask) {
      return this.logoutTask;
    }
    if (options.everywhere) {
      if (this.revokeAllTask) {
        return this.revokeAllTask;
      }
      // `account` signs this page out once IAM ended the sessions, also when that is uncertain.
      // A refused remote command must leave the ordinary sign-out available.
      const task = this.account("sessions/revoke-all")
        .then(() => undefined)
        .catch((error: unknown) => {
          const issue = asAuthError(error);
          if (issue.code !== "LOGOUT_UNCONFIRMED") {
            throw issue;
          }
        })
        .finally(() => {
          this.revokeAllTask = undefined;
        });
      this.revokeAllTask = task;
      return task;
    }
    const loginId = this.loginId;
    // Stop observers of this login at once. Let a sent exchange settle, so logout uses the last
    // rotation cookie even when the exchange completed on another replica.
    this.lifetime.abort();
    this.access = undefined;
    this.publish({ status: "loading" });
    const task = (async () => {
      await this.refreshTask?.catch(() => undefined);
      let issue: AuthError | undefined;
      try {
        await this.request("logout", loginId ? { loginId } : {});
      } catch {
        if (loginId) {
          // Wait for it: a navigation right after sign-out would cancel the request.
          await this.discard(loginId);
        }
        issue = new AuthError("LOGOUT_UNCONFIRMED", 503);
      }
      await this.replace(undefined, issue, "signed-out");
    })().finally(() => {
      this.logoutTask = undefined;
    });
    this.logoutTask = task;
    return task;
  }

  /** Set a new password with the proof from the reset link. */
  async resetPassword(password: string): Promise<void> {
    await this.request("reset", { password });
    if (this.view.status === "signed-in") {
      // IAM ended the sessions of the reset account, which may be the login of this browser.
      // Ask the cookie: the same account signs out here, another account stays signed in. The
      // check runs after the caller has shown the result, which a sign-out must not erase.
      void this.restore({ force: true }).catch(() => undefined);
    }
  }

  /** Accept an operator invitation as the current platform user. */
  async acceptInvitation(invitationId: string): Promise<void> {
    const access = await this.authorize();
    const signal = this.signal;
    try {
      await this.request("operator-invitation", { invitationId }, access.accessToken, signal);
    } catch (error) {
      // Only a local expiry is known to precede forwarding the invitation to IAM.
      if (!(error instanceof AuthError) || error.code !== "TOKEN_EXPIRED") {
        throw error;
      }
      const renewed = await this.authorize(signal, access.accessToken);
      await this.request("operator-invitation", { invitationId }, renewed.accessToken, signal);
    }
  }

  /**
   * Account self-service. An expired token is rotated once; a lost or foreign session ends the
   * login. `REAUTHENTICATION_REQUIRED` opens the reverification handler, when one is set. After the
   * user signed in again the call fails with `REVERIFIED`: the user repeats the action, because IAM
   * never runs a declined command on its own.
   */
  async account<A extends AccountAction>(
    action: A,
    input: AccountActions[A]["input"] = {} as AccountActions[A]["input"],
  ): Promise<AccountActions[A]["result"]> {
    let access = await this.authorize();
    // Taken after the first restore, which starts the generation this call belongs to.
    const signal = this.signal;
    for (let attempt = 0; ; attempt++) {
      try {
        const result = await this.request<AccountActions[A]["result"]>(
          "account/" + action,
          input,
          access.accessToken,
          signal,
        );
        if (signal.aborted) {
          throw changed();
        }
        if (SIGN_OUT_ACTIONS.has(action)) {
          // IAM ended every session of the user: this page and the other tabs sign out.
          await this.replace(undefined, undefined, "signed-out");
        }
        return result;
      } catch (error) {
        const issue = asAuthError(error);
        if (
          issue.code === "LOGOUT_UNCONFIRMED" &&
          SIGN_OUT_ACTIONS.has(action) &&
          !signal.aborted
        ) {
          // The handler forgot this session; the page must not keep using it.
          await this.discard(access.loginId);
          await this.replace(undefined, issue, "signed-out");
        }
        if (issue.code === "TOKEN_EXPIRED" && attempt === 0) {
          access = await this.authorize(signal, access.accessToken);
          continue;
        }
        if (issue.code === "REAUTHENTICATION_REQUIRED" && this.reverifier) {
          // The user signs in again; a cancelled prompt rejects with the original error. IAM
          // requires a new decision after that sign-in, so the declined action is not sent again.
          await this.reverifier();
          throw new AuthError("REVERIFIED", 409);
        }
        if (["TOKEN_INVALID", "SIGN_IN_REQUIRED", "LOGIN_CHANGED"].includes(issue.code)) {
          await this.handleError(issue, signal);
        }
        throw issue;
      }
    }
  }
}

/**
 * The public surface of `AuthClient` as a structural type. Each entry of the package is bundled
 * with its own declarations, so APIs that accept a client from another entry use this type.
 */
export type AuthClientApi = { [K in keyof AuthClient]: AuthClient[K] };
