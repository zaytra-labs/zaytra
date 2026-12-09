import type { ApolloClient } from "@apollo/client";

const AUTO_REFETCH_EXCLUDED_QUERIES = new Set([
  // The shared context is refreshed explicitly by the relevant flows.
  "CurrentUser",
  "CurrentProject",
  "Organization",
  "OrganizationBasic",
  // Sessions are refreshed explicitly after access is revoked.
  "MySessions",
]);

/**
 * TODO: replace the shared refetch with a global mapping from mutations to affected queries.
 *
 * 1. At the shared mutation execution point, obtain the GraphQL operation name, document,
 *    variables and result. The current defaultOptions.mutate.refetchQueries receives
 *    only the result, so it cannot reliably determine the originating operation.
 *    Do not bring back local refetchQueries in every hook: the rules must stay
 *    centralized and apply to both useMutation and client.mutate.
 * 2. Describe "mutation name -> query names" dependencies. For example, creating a role
 *    affects the role list, while updating one also affects the role card.
 *    Check dependencies across domains: members, roles and project settings.
 * 3. Intersect the dependencies with active observable queries and the current exclusions.
 *    Re-run only the matching queries with their current variables, preserving filters,
 *    sorting and pagination; do not create separate fetches with fixed variables.
 * 4. For mutations without a rule, temporarily keep the current refetch of active queries
 *    with exclusions. Distinguish a missing rule from an explicitly empty dependency list:
 *    an empty list means the mutation requires no refetch.
 * 5. As a next step, take entity IDs and the composition of aggregate operations into account:
 *    refresh the card only of the affected entity, and lists according to dependencies;
 *    distinguish changes to individual fields. To do this, select specific
 *    observable queries by variables, not just by operation names.
 * 6. Account for GraphQL errors, userErrors and partially applied operations:
 *    refresh data for the changes actually applied. Preserve the refetch waiting
 *    semantics and do not report a data refresh failure as a failed mutation save.
 * 7. Test the scenarios: known/unknown mutation, empty rule, excluded
 *    or inactive query, several active queries with different variables,
 *    partial success and a refetch error.
 */
/** Names of active screen queries that need a refetch after a regular mutation. */
export function getRefetchQueries(client: ApolloClient): string[] {
  const names = Array.from(client.getObservableQueries("active"))
    .map((query) => query.queryName)
    .filter(
      (name): name is string =>
        typeof name === "string" && !AUTO_REFETCH_EXCLUDED_QUERIES.has(name),
    );

  return [...new Set(names)];
}
