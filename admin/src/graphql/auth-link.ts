import { ApolloLink } from "@apollo/client";
import { ServerError } from "@apollo/client/errors";
import { catchError, defer, fromEvent, map, switchMap, takeUntil, throwError } from "rxjs";
import { pageSession, type PageSession } from "@/domains/auth/client";
import { AuthError, authCodes, type AuthCode } from "@/domains/auth/protocol";

const statusByCode: Partial<Record<AuthCode, number>> = {
  TOKEN_EXPIRED: 401,
  TOKEN_INVALID: 401,
  SESSION_INVALID: 401,
  GRANT_REVOKED: 401,
  FORBIDDEN: 403,
  ADMIN_CONTEXT_SCOPE_INVALID: 403,
  TENANT_SUSPENDED: 403,
  REAUTHENTICATION_REQUIRED: 403,
  RATE_LIMITED: 429,
  AUTH_UNAVAILABLE: 503,
  AUTH_CONFIGURATION_ERROR: 503,
};

function decision(result: ApolloLink.Result, response?: Response) {
  const code = result.errors
    ?.map((item) => item.extensions?.code)
    .find(
      (value): value is AuthCode =>
        typeof value === "string" &&
        authCodes.some((key) => key === value && statusByCode[key] !== undefined),
    );
  if (!code) {
    return;
  }
  const status = statusByCode[code];
  if (response && !response.ok && response.status !== status) {
    return;
  }
  const seconds = Number(response?.headers.get("retry-after"));
  const issue = new AuthError(
    code,
    status,
    Number.isSafeInteger(seconds) && seconds > 0 ? seconds : undefined,
  );
  // Only the gateway's onRequest hook sets this header, before invoking GraphQL.
  const unexecuted =
    response?.status === 401 &&
    response.headers.get("x-zaytra-execution") === "rejected" &&
    result.data === null &&
    result.errors?.length === 1;
  return { issue, unexecuted };
}

function rejection(error: unknown) {
  if (!ServerError.is(error)) {
    return;
  }
  try {
    return decision(JSON.parse(error.bodyText), error.response);
  } catch {
    return;
  }
}

function rejectScope(session: PageSession, issue: AuthError, signal: AbortSignal) {
  void session.handleError(issue, signal).catch(() => undefined);
}

/** UploadHttpLink builds both JSON and multipart requests downstream of this link. */
export function createAuthLink(
  selection: () => Record<string, string>,
  session: PageSession = pageSession,
) {
  return new ApolloLink((operation, forward) => {
    const signal = session.signal;
    const context = operation.getContext();
    const headers = new Headers(context.headers);
    for (const key of ["authorization", "x-project-name", "x-project-id", "x-organization-id"]) {
      headers.delete(key);
    }
    if (!context.withoutSelection && session.getSnapshot().notice !== "scope-reset") {
      for (const [key, value] of Object.entries(selection())) {
        headers.set(key, value);
      }
    }
    const stopped = () => new AuthError("LOGIN_CHANGED", 409);
    const send = (expired?: string): ReturnType<typeof forward> =>
      defer(() => session.authorize(signal, expired)).pipe(
        switchMap(({ accessToken }) => {
          if (signal.aborted) {
            throw stopped();
          }
          headers.set("authorization", "Bearer " + accessToken);
          operation.setContext({ headers: Object.fromEntries(headers) });
          return forward(operation).pipe(
            map((result) => {
              if (signal.aborted) {
                throw stopped();
              }
              const auth = decision(result, operation.getContext().response);
              if (auth) {
                if (auth.issue.code === "TOKEN_EXPIRED") {
                  if (!expired) {
                    void session.authorize(signal, accessToken).catch(() => undefined);
                  }
                  // A GraphQL result can include successful writes. Never replay it.
                } else {
                  rejectScope(session, auth.issue, signal);
                }
              }
              return result;
            }),
            catchError((error: unknown) => {
              if (signal.aborted) {
                return throwError(stopped);
              }
              const auth = rejection(error);
              if (!auth) {
                return throwError(() => error);
              }
              if (auth.issue.code === "TOKEN_EXPIRED" && !expired && auth.unexecuted) {
                return send(accessToken);
              }
              if (auth.issue.code === "TOKEN_EXPIRED" && !expired) {
                void session.authorize(signal, accessToken).catch(() => undefined);
              } else {
                rejectScope(session, auth.issue, signal);
              }
              return throwError(() => auth.issue);
            }),
          );
        }),
      );
    return send().pipe(
      takeUntil(
        fromEvent(signal, "abort").pipe(
          map(() => {
            throw stopped();
          }),
        ),
      ),
    );
  });
}
