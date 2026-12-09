import "reflect-metadata";
import { describe, expect, it, jest } from "@jest/globals";
import { AppScheduleDispatcher } from "./AppScheduleDispatcher.js";

type Deliver = { deliver(row: unknown): Promise<void> };

function dispatcher(input: { execute: unknown; broker: unknown; resolve?: unknown }) {
  return new AppScheduleDispatcher(
    { db: { execute: input.execute } } as never,
    {} as never,
    {} as never,
    input.broker as never,
    { resolve: input.resolve ?? jest.fn() } as never,
  ) as unknown as Deliver;
}

describe("App schedule run", () => {
  it.each(["2026-11-15 00:15:00+00", new Date("2026-11-15T00:15:00Z")])(
    "a resend keeps the identifier and the start time, read as %p",
    async (scheduledFor) => {
      const execute = jest.fn(async () => ({ rows: [] }));
      const startWorkflow = jest.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({
        workflowId: "app-schedule:saved-launch",
        status: "started",
      }));
      const getWorkflowStatus = jest.fn(async () => null);
      const resolve = jest.fn(async () => ({
        appCode: "zaytra-smtp",
        appVersion: "0.1.0",
        organizationId: "organization",
        projectId: "project",
        installationId: "installation",
      }));
      await dispatcher({ execute, broker: { startWorkflow, getWorkflowStatus }, resolve }).deliver({
        installation_id: "installation",
        organization_id: "organization",
        project_id: "project",
        app_code: "zaytra-smtp",
        name: "refreshReadiness",
        interval_ms: "900000",
        launch_workflow: "apps.zaytra-smtp.refreshReadiness",
        in_flight_workflow_id: "app-schedule:saved-launch",
        scheduled_for: scheduledFor,
        launch_generation: 3,
        lease_token: "lease",
        accepted_at: null,
      });
      expect(startWorkflow).toHaveBeenCalledWith(
        "apps.zaytra-smtp.refreshReadiness",
        expect.objectContaining({
          input: { scheduledFor: "2026-11-15T00:15:00.000Z", scheduleGeneration: 3 },
        }),
        expect.objectContaining({
          content: { scheduledFor: "2026-11-15T00:15:00.000Z", scheduleGeneration: 3 },
        }),
        expect.objectContaining({ workflowId: "app-schedule:saved-launch" }),
      );
      // SC-k7s2: DBOS history is read neither before the start nor after.
      expect(getWorkflowStatus).not.toHaveBeenCalled();
      expect(execute).toHaveBeenCalledTimes(1);
    },
  );

  it("SC-v3h8: treats an accepted run without an outcome as lost and does not start it again", async () => {
    const execute = jest.fn(async () => ({ rows: [] }));
    const startWorkflow = jest.fn(async () => ({
      workflowId: "app-schedule:lost-launch",
      status: "started",
    }));
    const getWorkflowStatus = jest.fn(async () => null);
    await dispatcher({ execute, broker: { startWorkflow, getWorkflowStatus } }).deliver({
      installation_id: "installation",
      app_code: "zaytra-smtp",
      name: "refreshReadiness",
      interval_ms: "60000",
      launch_workflow: "apps.zaytra-smtp.refreshReadiness",
      in_flight_workflow_id: "app-schedule:lost-launch",
      accepted_at: new Date("2026-12-04T12:00:00Z"),
      lease_token: "lease",
    });
    expect(startWorkflow).not.toHaveBeenCalled();
    expect(getWorkflowStatus).not.toHaveBeenCalled();
    expect(execute).toHaveBeenCalledTimes(1);
  });
});
