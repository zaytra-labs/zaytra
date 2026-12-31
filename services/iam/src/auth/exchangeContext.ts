import { isDate } from "node:util/types";
import { fromEpochMilliseconds, instant } from "@zaytra/drizzle-query";
import { OAuthInvariantError } from "./OAuthInvariantError.js";
import { AsyncLocalStorage } from "node:async_hooks";
import type { OAuthClaimExtensionInput } from "@better-auth/oauth-provider";
import type { BetterAuthOptions, DBAdapter, DBTransactionAdapter } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { APIError } from "better-auth/api";
import { v7 as uuidv7 } from "uuid";
import type { Database } from "../infrastructure/db/database.js";
import type { applicationOauthRefreshToken } from "../repositories/models/index.js";
import { hasExactStringValues } from "./applicationOAuthPolicy.js";
import {
  createCodeGrant,
  InvalidGrant,
  type ExchangeRequest,
  type GrantBinding,
} from "./grantBinding.js";
import { tokenKey } from "./tokenKey.js";

type Refresh = typeof applicationOauthRefreshToken.$inferSelect;
export type RefreshCandidate = Omit<Refresh, "realmId" | "grantId" | "predecessorId" | "endReason">;
type Evidence = Pick<GrantBinding, "userId" | "sessionId" | "scopes">;

interface Exchange {
  readonly tx: Database;
  readonly request: ExchangeRequest;
  readonly source?: GrantBinding;
  readonly grantId: string;
  readonly original?: Refresh;
  readonly pending: Set<Promise<unknown>>;
  scratch?: DBAdapter;
  closed: boolean;
  entered: boolean;
  failure?: unknown;
  evidence?: Evidence;
}

const exchanges = new AsyncLocalStorage<Exchange>();

export function assertExchangeOpen(realmId?: string) {
  const state = exchanges.getStore();
  if (state && (state.closed || (realmId && state.request.realm.id !== realmId))) {
    throw new OAuthInvariantError("OAuth transaction is unavailable");
  }
}

export function exchangeRequest(realmId: string) {
  assertExchangeOpen(realmId);
  const state = exchanges.getStore();
  return state?.entered ? state.request : undefined;
}

export function assertTokenEndpoint(
  tx: Database | null,
  realmId: string,
  body: Record<string, unknown>,
  options: BetterAuthOptions,
) {
  const state = exchanges.getStore();
  if (!state) {
    // Only IAM's authenticated exchange may reach the native token endpoint. A direct
    // HTTP or server API call is refused like the other IAM-owned OAuth endpoints.
    throw new APIError("NOT_FOUND");
  }
  assertExchangeOpen(realmId);
  if (state.entered || state.tx !== tx || body.grant_type !== state.request.grantType) {
    throw new OAuthInvariantError("Unbound OAuth endpoint");
  }
  const value = body.grant_type === "authorization_code" ? body.code : body.refresh_token;
  if (typeof value !== "string" || tokenKey(value, state.request.grantType) !== state.request.key) {
    throw new OAuthInvariantError("OAuth request changed");
  }
  if (body.scope !== state.request.requestedScopes?.join(" ")) {
    throw new OAuthInvariantError("OAuth scope changed");
  }
  state.scratch = memoryAdapter({
    oauthAccessToken: [],
    oauthRefreshToken: state.original
      ? [
          {
            ...structuredClone(state.original),
            createdAt: new Date(state.original.createdAt),
            expiresAt: new Date(state.original.expiresAt),
            authTime: state.original.authTime && new Date(state.original.authTime),
            revoked: state.original.revoked && new Date(state.original.revoked),
          },
        ]
      : [],
  })(options);
  state.entered = true;
}

/**
 * Installed once as the realm's database adapter. The exchange owns the memory
 * store, so provider middleware never replaces a shared or nested context.
 */
export function tokenAdapter(adapter: DBAdapter, realmId: string): DBAdapter {
  // Track only work started by this exchange. Ordinary realm requests pass through.
  function track<T>(operation: Promise<T>): Promise<T> {
    const state = exchanges.getStore();
    if (!state) {
      return operation;
    }
    state.pending.add(operation);
    const release = () => {
      state.pending.delete(operation);
    };
    void operation.then(release, (error: unknown) => {
      state.failure ??= error;
      release();
    });
    return operation;
  }
  function route(database: DBTransactionAdapter, transaction?: Exchange): DBTransactionAdapter {
    const storage = ({ model }: { model: string }) => {
      assertExchangeOpen(realmId);
      const state = exchanges.getStore();
      if (transaction && transaction !== state) {
        throw new OAuthInvariantError("OAuth transaction is unavailable");
      }
      if (!state || (model !== "oauthRefreshToken" && model !== "oauthAccessToken")) {
        return database;
      }
      if (!state.entered || !state.scratch) {
        throw new OAuthInvariantError("Unbound token storage");
      }
      return state.scratch;
    };
    return {
      ...database,
      create: (args) => track(storage(args).create(args)),
      findOne: (args) => track(storage(args).findOne(args)),
      findMany: (args) => track(storage(args).findMany(args)),
      update: (args) => track(storage(args).update(args)),
      updateMany: (args) => track(storage(args).updateMany(args)),
      incrementOne: (args) => track(storage(args).incrementOne(args)),
      consumeOne: (args) => track(storage(args).consumeOne(args)),
      delete: (args) => track(storage(args).delete(args)),
      deleteMany: (args) => track(storage(args).deleteMany(args)),
      count: (args) => track(storage(args).count(args)),
    };
  }
  return {
    ...route(adapter),
    transaction: (run) => {
      assertExchangeOpen(realmId);
      const state = exchanges.getStore();
      return track(adapter.transaction((tx) => run(route(tx, state))));
    },
  };
}

export async function runProvider(
  tx: Database,
  request: ExchangeRequest,
  source: GrantBinding | undefined,
  issue: () => Promise<Response>,
  original?: Refresh,
) {
  const state: Exchange = {
    tx,
    request,
    source,
    original,
    grantId: source?.grantId ?? uuidv7(),
    pending: new Set(),
    closed: false,
    entered: false,
  };
  let response: Response;
  try {
    response = await exchanges.run(state, issue);
  } finally {
    // Reject new work first, then let outstanding adapter calls release the connection.
    state.closed = true;
    await Promise.allSettled(state.pending);
  }
  if (state.failure) {
    throw state.failure;
  }
  const evidence = state.evidence;
  if (!response.ok || !evidence) {
    return { response, confirmed: undefined, candidates: [] };
  }
  const confirmed = source
    ? Object.freeze({ ...source, scopes: evidence.scopes })
    : await createCodeGrant(
        tx,
        request,
        evidence.userId,
        evidence.sessionId,
        evidence.scopes,
        state.grantId,
      );
  if (!state.scratch) {
    throw new OAuthInvariantError("Missing token storage");
  }
  if (await state.scratch.count({ model: "oauthAccessToken" })) {
    throw new OAuthInvariantError("Opaque access tokens are disabled");
  }
  const rows = await state.scratch.findMany<RefreshCandidate>({ model: "oauthRefreshToken" });
  // The memory adapter belongs to Better Auth. Convert only provider-owned fields,
  // never use its millisecond copy of the original grant to update the predecessor.
  const providerTime = (value: unknown) =>
    isDate(value) ? fromEpochMilliseconds(value.getTime()) : instant(value);
  const candidates = rows
    .filter((row) => row.id !== source?.predecessorId)
    .map((row) => ({
      ...row,
      createdAt: providerTime(row.createdAt),
      expiresAt: providerTime(row.expiresAt),
      authTime: row.authTime == null ? null : providerTime(row.authTime),
      revoked: row.revoked == null ? null : providerTime(row.revoked),
    }));
  return { response, confirmed, candidates };
}

/** Evidence only. No signing, database work or refresh write waits on this hook. */
export function confirmAccessGrant(realmId: string, input: OAuthClaimExtensionInput) {
  const state = exchanges.getStore();
  assertExchangeOpen(realmId);
  if (!state?.entered) {
    throw new OAuthInvariantError("Invalid OAuth issuance context");
  }
  try {
    const { user, client, sessionId, grantType, scopes, resources, referenceId } = input;
    if (
      !user?.id ||
      !sessionId ||
      referenceId !== realmId ||
      grantType !== state.request.grantType ||
      client.clientId !== state.request.clientId ||
      !hasExactStringValues(resources, [state.request.audience]) ||
      !scopes.length ||
      new Set(scopes).size !== scopes.length
    ) {
      throw new OAuthInvariantError("Invalid OAuth issuance context");
    }
    const { source, evidence } = state;
    const requested = state.request.requestedScopes;
    if (
      source &&
      (source.userId !== user.id ||
        source.sessionId !== sessionId ||
        scopes.some(
          (scope) => !source.scopes.includes(scope) || (requested && !requested.includes(scope)),
        ))
    ) {
      throw new InvalidGrant();
    }
    if (
      evidence &&
      (evidence.userId !== user.id ||
        evidence.sessionId !== sessionId ||
        !hasExactStringValues(scopes, evidence.scopes))
    ) {
      throw new OAuthInvariantError("Conflicting OAuth claims");
    }
    state.evidence = { userId: user.id, sessionId, scopes: Object.freeze([...scopes]) };
    return state.grantId;
  } catch (error) {
    state.failure = error;
    throw error;
  }
}
