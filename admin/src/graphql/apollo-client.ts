import { ApolloClient, InMemoryCache } from "@apollo/client-integration-nextjs";
import { ApolloLink, gql, type ApolloCache, type ApolloClient as CoreClient } from "@apollo/client";
import { captureAdminError } from "@/observability/sentry";
import { ErrorLink } from "@apollo/client/link/error";
import { CombinedGraphQLErrors } from "@apollo/client/errors";
import UploadHttpLink from "apollo-upload-client/UploadHttpLink.mjs";
import { createAuthLink } from "./auth-link";
import { AuthError } from "@/domains/auth/protocol";
import { getRefetchQueries } from "./refetch-queries";
import { getAdminRuntimeConfig } from "@/runtime-config/client";

/** Public GraphQL path from the shell's runtime configuration (`admin.graphql.public_path`). */
function graphqlEndpoint(): string {
  return getAdminRuntimeConfig().graphql.endpoint;
}

export function routeContext(path: string) {
  const parts = path.split("/").filter(Boolean);
  if (parts[0] === "workspace") {
    return { organization: parts[1] ?? null, project: null };
  }
  return parts.length >= 3
    ? { organization: parts[0]!, project: parts[1]! }
    : { organization: null, project: null };
}

type Selection = ReturnType<typeof routeContext>;
const routes = new WeakMap<object, Selection>();
/** The organization that each route named when it was selected. */
const organizationIds = new WeakMap<Selection, string>();
export function selectTenant(cache: object, route: Selection) {
  routes.set(cache, route);
}

const PROJECT_CONTEXT_QUERY = gql`
  query SelectedProject {
    currentProject {
      id
      name
    }
  }
`;

const ORGANIZATION_CONTEXT_QUERY = gql`
  query OrganizationContext($name: String!) {
    organization(by: { name: $name }) {
      id
      name
    }
  }
`;

export function getOrganizationIdFromUrl(cache: ApolloCache): string | null {
  const route = routes.get(cache);
  const name = route?.organization;
  if (!name) {
    return null;
  }
  const data = cache.readQuery<{ organization: { id: string; name: string } | null }>({
    query: ORGANIZATION_CONTEXT_QUERY,
    variables: { name },
  });
  if (data?.organization?.name === name) {
    organizationIds.set(route, data.organization.id);
  }
  // A mutation that renames the organization refetches its data before the router leaves the old name.
  return organizationIds.get(route) ?? null;
}

function selectionHeaders(cache: InMemoryCache) {
  const headers: Record<string, string> = {};
  const organizationId = getOrganizationIdFromUrl(cache);
  if (organizationId) {
    headers["x-organization-id"] = organizationId;
    const project = routes.get(cache)?.project;
    if (project) {
      const current = cache.readQuery<{ currentProject: { id: string; name: string } | null }>({
        query: PROJECT_CONTEXT_QUERY,
      })?.currentProject;
      // Keep the canonical selection even if a mutation has just renamed this project.
      // IAM rejects the old route until the router has selected the new one.
      if (current?.id) {
        headers["x-project-id"] = current.id;
      }
      headers["x-project-name"] = project;
    }
  }
  return headers;
}

export function makeClient() {
  const cache = new InMemoryCache({
    // Default entity keys are immutable IDs. Apollo includes all field arguments
    // in the cache key, so independent pages, filters, state and includeOutput
    // are not collapsed. The hooks that fetch more merge their own page only.
    typePolicies: {
      Query: {
        fields: {
          organization: {
            read(existing, { args, readField }) {
              const requested = args?.by?.name;
              if (existing && requested && readField("name", existing) !== requested) {
                return undefined;
              }
              return existing;
            },
          },
        },
      },
    },
  });

  const uploadLink = new UploadHttpLink({
    uri: () => graphqlEndpoint(),
    credentials: "omit",
    fetchOptions: { cache: "no-store" },
    headers: {
      "apollo-require-preflight": "true",
    },
  });

  const client: ApolloClient = new ApolloClient({
    cache,
    link: ApolloLink.from([
      new ErrorLink(({ error, operation }) => {
        // Resolver errors are owned by the backend. Only transport/protocol failures belong here.
        if (CombinedGraphQLErrors.is(error) || error instanceof AuthError) {
          return;
        }
        // UploadHttpLink aborts its own controller without forwarding the caller's reason.
        const signal = operation.getContext().fetchOptions?.signal;
        if (error.name === "AbortError" && signal?.aborted) {
          if (signal.reason?.name === "TimeoutError") {
            captureAdminError(signal.reason, "graphql.transport");
          }
          return;
        }
        captureAdminError(error, "graphql.transport");
      }),
      createAuthLink(() => selectionHeaders(cache)),
      uploadLink as unknown as ApolloLink,
    ]),
    defaultOptions: {
      watchQuery: {
        fetchPolicy: "cache-and-network",
      },
    },
  });

  // Apollo's default refetch callback only receives a result. Capture the
  // operation document at dispatch for hooks and imperative callers alike.
  client.mutate = new Proxy(client.mutate, {
    apply(mutate, receiver, [options]: [CoreClient.MutateOptions]) {
      const document = options.mutation;
      const configured: CoreClient.MutateOptions = { ...options };
      configured.refetchQueries ??= (result) =>
        result.data && !result.errors?.length
          ? getRefetchQueries(client, result.data, routes.get(cache)?.project ?? null, document)
          : [];
      return Reflect.apply(mutate, receiver, [configured]);
    },
  });
  return client;
}
