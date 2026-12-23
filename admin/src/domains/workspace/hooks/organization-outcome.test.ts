import { expect, it } from "vitest";
import { organizationOutcome, refreshRoster } from "./organization-outcome";
import type { ApiOrganizationUpdatePayload } from "@/graphql/types";

it("SC-ou34 distinguishes an unchanged operation from an absent result", () => {
  expect(
    organizationOutcome({
      operationResults: [{ applied: false, errors: [] }],
      userErrors: [],
    } as unknown as ApiOrganizationUpdatePayload),
  ).toEqual({ success: true, changed: false, userErrors: [] });
  expect(() => organizationOutcome()).toThrow();
});
it("SC-ou35 shows a primary cause once and never treats rollback as a change", () => {
  const cause = { code: "CONFLICT", field: ["operations", "members", "0", "grantAccess", "role"] };
  const payload = { operationResults: [{ applied: false, errors: [cause] }], userErrors: [cause] };
  expect(organizationOutcome(payload as unknown as ApiOrganizationUpdatePayload)).toEqual({
    success: false,
    changed: false,
    userErrors: [cause],
  });
});

it("refreshes only the roster for the changed organization and keeps its cursor", async () => {
  const calls: string[] = [];
  const { onQueryUpdated } = refreshRoster("a");
  for (const id of ["a", "b"]) {
    const variables = { id, after: "last" };
    await onQueryUpdated({
      queryName: "OrganizationMembers",
      variables,
      refetch: () => calls.push(id + variables.after),
    } as unknown as import("@apollo/client").ObservableQuery);
  }
  expect(calls).toEqual(["alast"]);
});
