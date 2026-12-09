import { ApolloClient, InMemoryCache } from "@apollo/client-integration-nextjs";
import { ApolloLink, gql } from "@apollo/client";
import { captureAdminError } from "@/observability/sentry";
import { ErrorLink } from "@apollo/client/link/error";
import { GraphQLWsLink } from "@apollo/client/link/subscriptions";
import { CombinedGraphQLErrors } from "@apollo/client/errors";
import { getMainDefinition } from "@apollo/client/utilities";
import { createClient as createGraphQLWsClient } from "graphql-ws";
import { Observable } from "rxjs";
import UploadHttpLink from "apollo-upload-client/UploadHttpLink.mjs";
import {
  getAccessToken,
  getRefreshToken,
  getStoredTokens,
  setStoredTokens,
  clearStoredTokens,
} from "@/domains/auth/utils";
import { TOKEN_REFRESH_MUTATION } from "@/domains/auth/graphql";
import { getRefetchQueries } from "./refetch-queries";
import { getAdminRuntimeConfig } from "@/runtime-config/client";

/** Public GraphQL path from the shell's runtime configuration (`admin.graphql.public_path`). */
function graphqlEndpoint(): string {
  return getAdminRuntimeConfig().graphql.endpoint;
}

// Extract project name from URL path (pattern: /:orgName/:projectName/...)
function getProjectNameFromUrl(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  const segments = window.location.pathname.split("/").filter(Boolean);
  // URL pattern: /orgName/projectName/...
  return segments.length >= 3 ? segments[1] : null;
}

// Extract organization name from organization and project routes.
function getOrganizationNameFromUrl(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  const segments = window.location.pathname.split("/").filter(Boolean);

  if (segments[0] === "workspace" && segments.length >= 2) {
    return segments[1];
  }

  // Project URL pattern: /orgName/projectName/...
  return segments.length >= 3 ? segments[0] : null;
}

const ORGANIZATION_CONTEXT_FRAGMENT = gql`
  fragment OrganizationContextFields on Organization {
    id
  }
`;

function getOrganizationIdFromUrl(cache: InMemoryCache): string | null {
  const organizationName = getOrganizationNameFromUrl();
  if (!organizationName) {
    return null;
  }

  const cacheId = cache.identify({
    __typename: "Organization",
    name: organizationName,
  });
  if (!cacheId) {
    return null;
  }

  return (
    cache.readFragment<{ id: string }>({
      id: cacheId,
      fragment: ORGANIZATION_CONTEXT_FRAGMENT,
    })?.id ?? null
  );
}

// Refresh token 60 seconds before expiry to avoid race conditions
const TOKEN_REFRESH_BUFFER_MS = 60 * 1000;

let isRefreshing = false;
let refreshPromise: Promise<string | null> | null = null;

function shouldRefreshToken(): boolean {
  const tokens = getStoredTokens();
  if (!tokens) {
    return false;
  }

  // Proactively refresh if token expires within buffer time
  return Date.now() >= tokens.expiresAt - TOKEN_REFRESH_BUFFER_MS;
}

async function performTokenRefresh(): Promise<string | null> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) {
    clearStoredTokens();
    return null;
  }

  try {
    const response = await fetch(graphqlEndpoint(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: TOKEN_REFRESH_MUTATION.loc?.source.body,
        variables: { input: { refreshToken } },
      }),
    });

    const result = await response.json();
    const token = result?.data?.authMutation?.tokenRefresh?.token;

    if (token) {
      setStoredTokens(token.accessToken, token.refreshToken, token.expiresIn);
      return token.accessToken;
    }

    clearStoredTokens();
    return null;
  } catch {
    clearStoredTokens();
    return null;
  }
}

export async function ensureFreshToken(): Promise<string | null> {
  const currentToken = getAccessToken();

  // No token - nothing to refresh
  if (!currentToken) {
    return null;
  }

  // Token is still fresh - use it
  if (!shouldRefreshToken()) {
    return currentToken;
  }

  // Token needs refresh - deduplicate concurrent refresh attempts
  if (isRefreshing && refreshPromise) {
    return refreshPromise;
  }

  isRefreshing = true;
  refreshPromise = performTokenRefresh().finally(() => {
    isRefreshing = false;
    refreshPromise = null;
  });

  return refreshPromise;
}

export function getAdminRequestHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const token = getAccessToken();
  const projectName = getProjectNameFromUrl();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (projectName) {
    headers["x-project-name"] = projectName;
  }
  return headers;
}

// Proactive token refresh link - refreshes token BEFORE request if needed
function createProactiveRefreshLink(cache: InMemoryCache) {
  return new ApolloLink((operation, forward) => {
    return new Observable((observer) => {
      let cancelled = false;
      let downstream: { unsubscribe: () => void } | undefined;
      ensureFreshToken()
        .then((token) => {
          if (cancelled) {
            return undefined;
          }
          const oldHeaders = operation.getContext().headers || {};
          const headers: Record<string, string> = { ...oldHeaders };

          if (token) {
            headers.Authorization = `Bearer ${token}`;
          }

          const projectName = getProjectNameFromUrl();
          if (projectName) {
            headers["x-project-name"] = projectName;
          }

          const organizationId = getOrganizationIdFromUrl(cache);
          if (organizationId) {
            headers["x-organization-id"] = organizationId;
          }

          operation.setContext({ headers });
          downstream = forward(operation).subscribe(observer);
          return undefined;
        })
        .catch(() => {
          if (cancelled) {
            return;
          }
          // If proactive refresh fails, still try the request
          // The error link will handle 401 as fallback
          downstream = forward(operation).subscribe(observer);
        });
      return () => {
        cancelled = true;
        downstream?.unsubscribe();
      };
    });
  });
}

// Fallback error link - handles 401 if proactive refresh missed it
function createErrorLink(cache: InMemoryCache) {
  return new ErrorLink(({ error, operation, forward }) => {
    if (!CombinedGraphQLErrors.is(error)) {
      return;
    }

    const isUnauthenticated = error.errors.some((e) => e.extensions?.code === "UNAUTHENTICATED");

    if (!isUnauthenticated) {
      return;
    }

    const refreshToken = getRefreshToken();
    if (!refreshToken) {
      clearStoredTokens();
      return;
    }

    // Use the same refresh mechanism to avoid duplicate refreshes
    return new Observable((observer) => {
      let cancelled = false;
      let downstream: { unsubscribe: () => void } | undefined;
      ensureFreshToken()
        .then((token) => {
          if (cancelled) {
            return undefined;
          }
          if (token) {
            const oldHeaders = operation.getContext().headers || {};
            const headers: Record<string, string> = {
              ...oldHeaders,
              Authorization: `Bearer ${token}`,
            };

            const projectName = getProjectNameFromUrl();
            if (projectName) {
              headers["x-project-name"] = projectName;
            }

            const organizationId = getOrganizationIdFromUrl(cache);
            if (organizationId) {
              headers["x-organization-id"] = organizationId;
            }

            operation.setContext({ headers });
            downstream = forward(operation).subscribe(observer);
          } else {
            observer.error(new Error("Token refresh failed"));
          }
          return undefined;
        })
        .catch(() => {
          if (cancelled) {
            return;
          }
          observer.error(new Error("Token refresh failed"));
        });
      return () => {
        cancelled = true;
        downstream?.unsubscribe();
      };
    });
  });
}

export function makeClient() {
  const cache = new InMemoryCache({
    typePolicies: {
      Query: {
        fields: {
          userQuery: { merge: true },
        },
      },
      Organization: {
        keyFields: ["name"],
      },
      Project: {
        keyFields: ["name"],
      },
      // Feature queries select different fields of this unnormalized namespace.
      ProjectQuery: { merge: true },
    },
  });

  const uploadLink = new UploadHttpLink({
    uri: () => graphqlEndpoint(),
    credentials: "include",
    fetchOptions: { cache: "no-store" },
    headers: {
      "apollo-require-preflight": "true",
    },
  });
  const transportLink =
    typeof window === "undefined"
      ? (uploadLink as unknown as ApolloLink)
      : ApolloLink.split(
          ({ query }) => {
            const definition = getMainDefinition(query);
            return (
              definition.kind === "OperationDefinition" && definition.operation === "subscription"
            );
          },
          new GraphQLWsLink(
            createGraphQLWsClient({
              url: getGraphQLWebSocketEndpoint(),
              lazy: true,
              retryAttempts: Infinity,
              shouldRetry: () => true,
              connectionParams: async () => {
                const token = await ensureFreshToken();
                const params: Record<string, string> = {};
                if (token) {
                  params.authorization = `Bearer ${token}`;
                }
                const projectName = getProjectNameFromUrl();
                if (projectName) {
                  params["x-project-name"] = projectName;
                }
                const organizationId = getOrganizationIdFromUrl(cache);
                if (organizationId) {
                  params["x-organization-id"] = organizationId;
                }
                return params;
              },
            }),
          ),
          uploadLink as unknown as ApolloLink,
        );

  const client: ApolloClient = new ApolloClient({
    cache,
    // Order: error handling -> auth/context -> operation-specific HTTP or WebSocket transport.
    link: ApolloLink.from([
      new ErrorLink(({ error }) => {
        // Resolver errors are owned by the backend. Only transport/protocol failures belong here.
        if (!CombinedGraphQLErrors.is(error)) {
          captureAdminError(error, "graphql.transport");
        }
      }),
      createErrorLink(cache),
      createProactiveRefreshLink(cache),
      transportLink,
    ]),
    defaultOptions: {
      mutate: {
        refetchQueries: (result) =>
          result.data && !result.errors?.length && !("authMutation" in result.data)
            ? getRefetchQueries(client)
            : [],
      },
      watchQuery: {
        fetchPolicy: "cache-and-network",
      },
    },
  });

  return client;
}

function getGraphQLWebSocketEndpoint(): string {
  const endpoint = new URL(graphqlEndpoint(), window.location.origin);
  endpoint.protocol = endpoint.protocol === "https:" ? "wss:" : "ws:";
  return endpoint.toString();
}
