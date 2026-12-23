import { DBOS } from "@dbos-inc/dbos-sdk";
import { jest } from "@jest/globals";
import { DEFAULT_COMPENSATION_RETRY, type OnCompensationExhausted } from "../core/types.js";
import { TRANSACTIONAL_STEP_METADATA_KEY } from "../transaction/decorators.js";
import { SagaExecutionContext } from "./SagaExecutionContext.js";
import { executeCompensations, WorkflowCompensationError } from "./compensation.js";

describe("executeCompensations", () => {
  const logger = {
    debug: jest.fn(),
    error: jest.fn(),
  };

  beforeEach(() => {
    jest.restoreAllMocks();
    logger.debug.mockClear();
    logger.error.mockClear();
  });

  it("compensates completed steps in reverse order with their original arguments", async () => {
    jest.spyOn(DBOS, "runStep").mockImplementation(async (callback) => callback());

    const calls: string[] = [];
    const instance = {
      async compensateReserveQuota(ticketId: string) {
        calls.push(`quota:${ticketId}`);
      },
      async compensateAllocateStorage(ticketId: string, amount: number) {
        calls.push(`storage:${ticketId}:${amount}`);
      },
    };
    const context = new SagaExecutionContext("workflow-1");
    context.recordStep("reserveQuota", "reserveQuota", ["ticket-1"], {});
    context.recordStep("allocateStorage", "allocateStorage", ["ticket-1", 42], {});

    const result = await executeCompensations({
      instance,
      context,
      retryPolicy: DEFAULT_COMPENSATION_RETRY,
      onCompensationExhausted: jest.fn<OnCompensationExhausted>(),
      logger,
    });

    expect(result).toEqual({ compensationFailed: false, failures: [] });
    expect(calls).toEqual(["storage:ticket-1:42", "quota:ticket-1"]);
    expect(DBOS.runStep).toHaveBeenNthCalledWith(1, expect.any(Function), {
      name: "compensate:allocateStorage",
      retriesAllowed: true,
      maxAttempts: 10,
      intervalSeconds: 1,
      backoffRate: 2,
    });
  });

  it("reports an exhausted compensation and continues compensating earlier steps", async () => {
    jest.spyOn(DBOS, "runStep").mockImplementation(async (callback) => callback());

    const compensated: string[] = [];
    const failure = new Error("release unavailable");
    const instance = {
      async compensateReserveQuota() {
        compensated.push("quota");
      },
      async compensateAllocateStorage() {
        throw failure;
      },
    };
    const context = new SagaExecutionContext("workflow-2");
    context.recordStep("reserveQuota", "reserveQuota", ["ticket-2"], {});
    context.recordStep("allocateStorage", "allocateStorage", ["ticket-2", 21], {});
    const onCompensationExhausted = jest.fn<OnCompensationExhausted>();

    const result = await executeCompensations({
      instance,
      context,
      retryPolicy: DEFAULT_COMPENSATION_RETRY,
      onCompensationExhausted,
      logger,
    });

    expect(result).toEqual({
      compensationFailed: true,
      failures: [
        {
          step: "allocateStorage",
          method: "compensateAllocateStorage",
          error: failure,
        },
      ],
    });
    expect(compensated).toEqual(["quota"]);
    expect(onCompensationExhausted).toHaveBeenCalledWith(
      "allocateStorage",
      "compensateAllocateStorage",
      failure,
      { sagaId: "workflow-2", args: ["ticket-2", 21] },
    );
  });

  it("continues compensating and preserves diagnostics when the exhaustion callback fails", async () => {
    jest.spyOn(DBOS, "runStep").mockImplementation(async (callback) => callback());

    const compensated: string[] = [];
    const compensationError = new Error("release unavailable");
    const notificationError = new Error("DLQ unavailable");
    const instance = {
      async compensateReserveQuota() {
        compensated.push("quota");
      },
      async compensateAllocateStorage() {
        throw compensationError;
      },
    };
    const context = new SagaExecutionContext("workflow-notification-failure");
    context.recordStep("reserveQuota", "reserveQuota", [], {});
    context.recordStep("allocateStorage", "allocateStorage", [], {});

    const result = await executeCompensations({
      instance,
      context,
      retryPolicy: DEFAULT_COMPENSATION_RETRY,
      onCompensationExhausted: async () => {
        throw notificationError;
      },
      logger,
    });

    expect(compensated).toEqual(["quota"]);
    expect(result).toEqual({
      compensationFailed: true,
      failures: [
        {
          step: "allocateStorage",
          method: "compensateAllocateStorage",
          error: compensationError,
          notificationError,
        },
      ],
    });
    expect(logger.error).toHaveBeenCalledWith(
      {
        sagaId: "workflow-notification-failure",
        step: "allocateStorage",
        method: "compensateAllocateStorage",
        error: notificationError,
      },
      "Compensation exhaustion notification failed",
    );
  });

  it("SC-r7m2: compensates an external effect before the local write, each in its own boundary", async () => {
    const runStep = jest.spyOn(DBOS, "runStep").mockImplementation(async (callback) => callback());
    const calls: string[] = [];
    const instance = {
      async compensateCreateProject(projectId: string) {
        calls.push(`write:${projectId}`);
      },
      async compensateProvisionAccess(projectId: string, role: string) {
        calls.push(`effect:${projectId}:${role}`);
      },
    };
    Reflect.defineMetadata(
      TRANSACTIONAL_STEP_METADATA_KEY,
      { name: "compensateCreateProject" },
      instance,
      "compensateCreateProject",
    );
    const context = new SagaExecutionContext("workflow-mixed");
    context.recordStep("createProject", "createProject", ["project-1"], {}, "transactional-step");
    context.recordStep("provisionAccess", "provisionAccess", ["project-1", "admin"], {});

    const result = await executeCompensations({
      instance,
      context,
      retryPolicy: DEFAULT_COMPENSATION_RETRY,
      onCompensationExhausted: jest.fn<OnCompensationExhausted>(),
      logger,
    });

    expect(result).toEqual({ compensationFailed: false, failures: [] });
    expect(calls).toEqual(["effect:project-1:admin", "write:project-1"]);
    // Only the external effect is a DBOS step; the write commits with its own checkpoint.
    expect(runStep).toHaveBeenCalledTimes(1);
    expect(runStep).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({ name: "compensate:provisionAccess" }),
    );
  });

  it("executes a transactional compensation through its own transactional boundary", async () => {
    const runStep = jest.spyOn(DBOS, "runStep");
    const instance = {
      compensateCreateProject: jest.fn(async (_projectId: string) => undefined),
    };
    Reflect.defineMetadata(
      TRANSACTIONAL_STEP_METADATA_KEY,
      { name: "compensateCreateProject" },
      instance,
      "compensateCreateProject",
    );
    const context = new SagaExecutionContext("workflow-3");
    context.recordStep("createProject", "createProject", ["project-1"], {}, "transactional-step");

    const result = await executeCompensations({
      instance,
      context,
      retryPolicy: DEFAULT_COMPENSATION_RETRY,
      onCompensationExhausted: jest.fn<OnCompensationExhausted>(),
      logger,
    });

    expect(result).toEqual({ compensationFailed: false, failures: [] });
    expect(instance.compensateCreateProject).toHaveBeenCalledWith("project-1");
    expect(runStep).not.toHaveBeenCalled();
  });

  it("SC-h8q5: rejects a non-transactional compensation for a transactional step", async () => {
    const configurationErrors: Error[] = [];
    const instance = {
      compensateCreateProject: jest.fn(async () => undefined),
    };
    const context = new SagaExecutionContext("workflow-4");
    context.recordStep("createProject", "createProject", [], {}, "transactional-step");

    const result = await executeCompensations({
      instance,
      context,
      retryPolicy: DEFAULT_COMPENSATION_RETRY,
      onCompensationExhausted: async (_step, _method, error) => {
        configurationErrors.push(error);
      },
      logger,
    });

    expect(result.compensationFailed).toBe(true);
    expect(result.failures).toEqual([
      {
        step: "createProject",
        method: "compensateCreateProject",
        error: configurationErrors[0],
      },
    ]);
    expect(instance.compensateCreateProject).not.toHaveBeenCalled();
    expect(configurationErrors[0]?.message).toContain("must be decorated with @TransactionalStep");
  });

  it("rejects a transactional compensation for a workflow step", async () => {
    const configurationErrors: Error[] = [];
    const instance = {
      compensateProvisionAccess: jest.fn(async () => undefined),
    };
    Reflect.defineMetadata(
      TRANSACTIONAL_STEP_METADATA_KEY,
      { name: "compensateProvisionAccess" },
      instance,
      "compensateProvisionAccess",
    );
    const context = new SagaExecutionContext("workflow-5");
    context.recordStep("provisionAccess", "provisionAccess", [], {});

    const result = await executeCompensations({
      instance,
      context,
      retryPolicy: DEFAULT_COMPENSATION_RETRY,
      onCompensationExhausted: async (_step, _method, error) => {
        configurationErrors.push(error);
      },
      logger,
    });

    expect(result.compensationFailed).toBe(true);
    expect(result.failures).toEqual([
      {
        step: "provisionAccess",
        method: "compensateProvisionAccess",
        error: configurationErrors[0],
      },
    ]);
    expect(instance.compensateProvisionAccess).not.toHaveBeenCalled();
    expect(configurationErrors[0]?.message).toContain(
      "must not be decorated with @TransactionalStep",
    );
  });

  it("preserves compensation failures and the original workflow error", () => {
    const workflowError = new Error("provision failed");
    const compensationError = new Error("IAM removal failed");
    const error = new WorkflowCompensationError("workflow-6", workflowError, [
      {
        step: "provisionAccess",
        method: "compensateProvisionAccess",
        error: compensationError,
      },
    ]);

    expect(error.workflowError).toBe(workflowError);
    expect(error.failures).toEqual([
      {
        step: "provisionAccess",
        method: "compensateProvisionAccess",
        name: "Error",
        message: "IAM removal failed",
      },
    ]);
    expect(error.cause).toBeInstanceOf(AggregateError);
    expect((error.cause as AggregateError).errors).toEqual([compensationError]);
    expect((error.cause as AggregateError).cause).toBe(workflowError);
  });

  it("includes exhaustion notification failures in workflow diagnostics", () => {
    const workflowError = new Error("provision failed");
    const compensationError = new Error("IAM removal failed");
    const notificationError = new Error("DLQ unavailable");
    const error = new WorkflowCompensationError("workflow-7", workflowError, [
      {
        step: "provisionAccess",
        method: "compensateProvisionAccess",
        error: compensationError,
        notificationError,
      },
    ]);

    expect(error.failures).toEqual([
      {
        step: "provisionAccess",
        method: "compensateProvisionAccess",
        name: "Error",
        message: "IAM removal failed",
        notification: { name: "Error", message: "DLQ unavailable" },
      },
    ]);
    expect((error.cause as AggregateError).errors).toEqual([compensationError, notificationError]);
  });
});
