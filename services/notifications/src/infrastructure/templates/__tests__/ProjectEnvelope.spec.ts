import { NotificationProjectUnavailableError, toProjectEnvelope } from "../ProjectEnvelope.js";

describe("notification project identity", () => {
  it("SC-nd3b: exposes only the project ID and public display name", () => {
    const identity = { id: "p", organizationId: "org", displayName: "Acme", name: "acme" };
    expect(toProjectEnvelope(identity)).toEqual({ id: "p", displayName: "Acme" });
  });
  it("rejects an invalid project identity", () => {
    expect(() => toProjectEnvelope({ id: "p", displayName: "  " })).toThrow(
      NotificationProjectUnavailableError,
    );
  });
});
