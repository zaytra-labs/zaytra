import { randomUUID } from "node:crypto";
import { expect, it } from "@jest/globals";
import { hashContent } from "@zaytra/service-runtime";
import { parseApplicationUserFact } from "../services/ApplicationUserLifecyclePort.js";

const identity = {
  applicationId: randomUUID(),
  organizationId: randomUUID(),
  applicationUserId: randomUUID(),
};
const at = "2026-01-01T00:00:00.000Z";
const refused = expect.objectContaining({ code: "INVALID_INPUT" });

it("SC-m8qa rejects a creation fact without a complete identity", () => {
  expect(parseApplicationUserFact("applicationUserCreatedEvent", identity)).toEqual(identity);
  for (const change of [
    { applicationId: "application" },
    { organizationId: undefined },
    { applicationUserId: " " },
  ]) {
    expect(() =>
      parseApplicationUserFact("applicationUserCreatedEvent", { ...identity, ...change }),
    ).toThrow(refused);
  }
});

it("SC-r7gx rejects a corrupted list of changed fields as a whole", () => {
  const update = { ...identity, changedFields: ["email"], updatedAt: at };
  expect(parseApplicationUserFact("applicationUserUpdatedEvent", update)).toEqual(update);
  for (const change of [
    { changedFields: [] },
    { changedFields: ["email", "password"] },
    { changedFields: ["email", "email"] },
    { updatedAt: undefined },
    { updatedAt: "yesterday" },
  ]) {
    expect(() =>
      parseApplicationUserFact("applicationUserUpdatedEvent", { ...update, ...change }),
    ).toThrow(refused);
  }
});

it("SC-v6mp gives the same identity to every order of the changed fields", () => {
  const facts = [
    ["firstName", "email"],
    ["email", "firstName"],
  ].map((changedFields) =>
    parseApplicationUserFact("applicationUserUpdatedEvent", {
      ...identity,
      changedFields,
      updatedAt: at,
    }),
  );
  expect(facts[0]!.changedFields).toEqual(["email", "firstName"]);
  expect(hashContent(facts[0])).toBe(hashContent(facts[1]));
});

it("SC-e7hs rejects a status fact that is not a transition", () => {
  const change = { ...identity, previousStatus: "active", status: "blocked", changedAt: at };
  expect(parseApplicationUserFact("applicationUserStatusChangedEvent", change)).toEqual(change);
  for (const invalid of [
    { status: "active" },
    { status: "deleted" },
    { previousStatus: undefined },
    { changedAt: undefined },
  ]) {
    expect(() =>
      parseApplicationUserFact("applicationUserStatusChangedEvent", { ...change, ...invalid }),
    ).toThrow(refused);
  }
});
