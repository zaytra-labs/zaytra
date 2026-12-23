import { ApolloClient, ApolloLink, HttpLink, InMemoryCache } from "@apollo/client";
import { pageSession } from "@/domains/auth/client";
import { createAuthLink } from "@/graphql/auth-link";

/** Request header naming the organization of a Billing Ops root; the server puts it in the signed context. */
const ORGANIZATION_HEADER = "x-zaytra-ops-organization";

/**
 * Billing Ops roots read their tenant from the signed operator context, not from arguments. An
 * operation names it with `context: { opsOrganization }`.
 */
const organizationLink = new ApolloLink((operation, forward) => {
  const { opsOrganization, headers } = operation.getContext();
  const next = new Headers(headers);
  next.delete(ORGANIZATION_HEADER);
  if (typeof opsOrganization === "string" && opsOrganization) {
    next.set(ORGANIZATION_HEADER, opsOrganization);
  }
  operation.setContext({ headers: Object.fromEntries(next) });
  return forward(operation);
});

/**
 * Apollo client of the operator console. It shares the page session and the auth link with the
 * tenant client, sends no tenant selection, and talks only to the Ops GraphQL route of its host.
 */
export function makeOpsClient(endpoint: string) {
  return new ApolloClient({
    cache: new InMemoryCache(),
    link: ApolloLink.from([
      organizationLink,
      createAuthLink(() => ({}), pageSession),
      new HttpLink({
        uri: endpoint,
        credentials: "same-origin",
        fetchOptions: { cache: "no-store" },
        headers: { "x-zaytra-admin": "1" },
      }),
    ]),
    defaultOptions: {
      watchQuery: { fetchPolicy: "cache-and-network" },
    },
  });
}
