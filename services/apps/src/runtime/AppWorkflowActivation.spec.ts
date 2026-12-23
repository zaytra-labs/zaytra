import "reflect-metadata";
import { describe, expect, it, jest } from "@jest/globals";

const dbos: { workflowID: string | undefined } = { workflowID: undefined };
const passthrough = () => () => undefined;

jest.unstable_mockModule("@zaytra/service-runtime", () => ({
  ConfiguredInstance: class {
    constructor(readonly name: string) {}
  },
  DBOS: dbos,
  FatalError: class extends Error {},
  Workflow: passthrough,
  WorkflowStep: passthrough,
}));

// The outcome store's repository needs the full runtime; the wrapper only uses the recorder port.
jest.unstable_mockModule("../repositories/Repository.js", () => ({ Repository: class {} }));

const { AppWorkflowActivation } = await import("./AppWorkflowActivation.js");
const { AppContextRunner } = await import("./AppContextRunner.js");

const context = {
  appCode: "zaytra-smtp",
  appVersion: "0.1.0",
  organizationId: "organization",
  projectId: "project",
  installationId: "installation",
  grantedScopes: [],
};

function activation(run: () => Promise<unknown>) {
  const record = jest.fn(async (_workflowId: string, _errorCode: string | null) => undefined);
  const instance = new AppWorkflowActivation({
    instanceName: "zaytra-smtp.refreshReadiness",
    manifest: { code: "zaytra-smtp", scopes: [] } as never,
    workflow: { run } as never,
    installations: { resolveDurable: async () => context } as never,
    contextRunner: new AppContextRunner(),
    scheduleOutcomes: { record },
  });
  const invocation = {
    context: { schemaVersion: 1, ...context, actor: { type: "SYSTEM" } },
    input: {},
  };
  return {
    record,
    run: () =>
      instance.run(invocation as never, {
        callerService: "apps",
        scope: {
          kind: "organization",
          instanceId: "test",
          organizationId: context.organizationId,
          projectId: context.projectId,
        },
      }),
  };
}

describe("Outcome of a scheduled App run", () => {
  it("SC-k7s2: the wrapper records the success of a scheduled run", async () => {
    dbos.workflowID = "app-schedule:launch";
    const { record, run } = activation(async () => "done");
    await expect(run()).resolves.toBe("done");
    expect(record).toHaveBeenCalledWith("app-schedule:launch", null);
  });

  it("SC-k7s2: an App error releases the schedule with code APP_SCHEDULE_WORKFLOW_FAILED", async () => {
    dbos.workflowID = "app-schedule:launch";
    const { record, run } = activation(async () => {
      throw new Error("provider failed");
    });
    await expect(run()).rejects.toThrow("provider failed");
    expect(record).toHaveBeenCalledWith("app-schedule:launch", "APP_SCHEDULE_WORKFLOW_FAILED");
  });

  it("does not record an outcome for a non-scheduled run", async () => {
    dbos.workflowID = "command-launch";
    const { record, run } = activation(async () => "done");
    await run();
    expect(record).not.toHaveBeenCalled();
  });
});
