import { describe, expect, it } from "@jest/globals";
import { getCommandContinuation, type CommandGroupIdentity } from "./contracts.js";

const command: CommandGroupIdentity = {
  organizationId: "organization",
  projectId: "project",
  workflowName: "documents.documentUpdate",
  workflowId: "original-command",
  groupId: "options",
  positions: [0, 1],
};

describe("command application continuation", () => {
  it("SC-cm03: never repeats a write with an unknown outcome", () => {
    for (const reason of [
      "COMMAND_RUNNING",
      "RESULT_UNAVAILABLE",
      "QUIESCENCE_UNCONFIRMED",
    ] as const) {
      expect(getCommandContinuation({ outcome: "unknown", command, reason })).toBe(
        "resolve-outcome",
      );
    }
  });

  it("SC-cm02: a committed no-op is complete without another write or event", () => {
    expect(
      getCommandContinuation({
        outcome: "applied",
        command,
        changed: false,
        actor: { type: "user", id: "original-author" },
        result: { revisionId: "revision" },
      }),
    ).toBe("complete");
  });

  it("SC-cm04: an applied group only permits effect recovery", () => {
    expect(
      getCommandContinuation({
        outcome: "applied",
        command,
        changed: true,
        actor: { type: "user", id: "original-author" },
        application: {
          subject: { type: "document", id: "document" },
          appliedAt: "2026-09-10T12:00:00.000Z",
          applicationSequence: "9007199254740993",
        },
        result: { revisionId: "revision" },
        changes: { priority: { before: 100, after: 200 } },
      }),
    ).toBe("recover-effects");
  });

  it("SC-cm03: only proven non-application permits another write", () => {
    expect(
      getCommandContinuation({
        outcome: "not_applied",
        command,
        reason: "ROLLED_BACK_AND_QUIESCENT",
      }),
    ).toBe("retry-write");
  });
});
