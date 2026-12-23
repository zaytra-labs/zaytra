import type { ApiOrganizationUpdatePayload } from "@/graphql/types";

export function organizationOutcome(payload?: ApiOrganizationUpdatePayload | null) {
  const operations = payload?.operationResults ?? [];
  const all = [...(payload?.userErrors ?? []), ...operations.flatMap((op) => op.errors)];
  const userErrors = Array.from(
    new Map(all.map((error) => [JSON.stringify([error.code, error.field]), error])).values(),
  );
  if (!operations.length && !userErrors.length) {
    throw new Error("Missing organization update result");
  }
  const success = operations.length > 0 && userErrors.length === 0;
  return { success, changed: success && operations.some((op) => op.applied), userErrors };
}

// Each active page has its own cursor. Refresh only pages of the organization that changed.
export function refreshRoster(organizationId: string) {
  return {
    awaitRefetchQueries: true,
    refetchQueries: ["OrganizationMembers"],
    onQueryUpdated(query: import("@apollo/client").ObservableQuery) {
      return query.queryName === "OrganizationMembers" && query.variables.id === organizationId
        ? query.refetch()
        : false;
    },
  };
}

// A role can affect the visible grants of the active subject as well as a roster page.
export const refreshRoleViews = {
  refetchQueries: ["Organization", "OrganizationMembers", "CurrentProject"],
};
