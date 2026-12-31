import "reflect-metadata";
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { DrizzleQueryError } from "drizzle-orm/errors";
import { isTransientOperationFailure } from "../step/retryOperation.js";
import { DBOS } from "@dbos-inc/dbos-sdk";
import type { DrizzleDataSource, TransactionConfig } from "@dbos-inc/drizzle-datasource";
import { SagaExecutionContext, sagaContextStorage } from "../saga/SagaExecutionContext.js";
import { getSignal } from "../step/StepExecutionContext.js";
import { createTransactionalStep, TRANSACTIONAL_STEP_METADATA_KEY } from "./decorators.js";
import { TransactionalStepConfigurationError } from "./errors.js";
import { runTransactionalStep, type TransactionManagerLike } from "./runTransactionalStep.js";

interface ScopedDatabase {
  readonly kind: "transaction";
}

function createRuntime() {
  const database: ScopedDatabase = { kind: "transaction" };
  const callbackOrder: string[] = [];
  let receivedOptions: TransactionConfig | undefined;

  const txManager: TransactionManagerLike<ScopedDatabase> = {
    async runWithExistingTransaction(tx, callback) {
      expect(tx).toBe(database);
      callbackOrder.push("manager");
      return callback();
    },
  };
  const dataSource = {
    get client() {
      return database;
    },
    async runTransaction<TResult>(callback: () => Promise<TResult>, options?: TransactionConfig) {
      receivedOptions = options;
      callbackOrder.push("datasource");
      return callback();
    },
  } as unknown as DrizzleDataSource<ScopedDatabase>;

  return {
    dataSource,
    callbackOrder,
    database,
    get receivedOptions() {
      return receivedOptions;
    },
    txManager,
  };
}

describe("runTransactionalStep", () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.spyOn(DBOS, "workflowID", "get").mockReturnValue("workflow-1");
    jest.spyOn(DBOS, "isInWorkflow").mockReturnValue(true);
  });

  it("injects the datasource transaction and a never-aborted step signal", async () => {
    const runtime = createRuntime();

    const result = await runTransactionalStep(
      async () => {
        runtime.callbackOrder.push("callback");
        expect(getSignal().aborted).toBe(false);
        return "result";
      },
      {
        methodName: "writeDocuments",
        isolationLevel: "serializable",
        txManager: () => runtime.txManager,
        dataSource: () => runtime.dataSource,
      },
    );

    expect(result).toBe("result");
    expect(runtime.callbackOrder).toEqual(["datasource", "manager", "callback"]);
    expect(runtime.receivedOptions).toEqual({
      name: "writeDocuments",
      isolationLevel: "serializable",
    });
    expect(runtime.receivedOptions).not.toHaveProperty("readOnly");
    expect(runtime.receivedOptions).not.toHaveProperty("timeoutMs");
    expect(runtime.receivedOptions).not.toHaveProperty("retry");
  });

  it("requires the direct DBOS workflow body before resolving dependencies", () => {
    jest.restoreAllMocks();
    jest.spyOn(DBOS, "workflowID", "get").mockReturnValue(undefined);
    jest.spyOn(DBOS, "isInWorkflow").mockReturnValue(false);
    const txManager = jest.fn<() => TransactionManagerLike<ScopedDatabase>>();
    const dataSource = jest.fn<() => DrizzleDataSource<ScopedDatabase>>();

    expect(() =>
      runTransactionalStep(async () => null, {
        methodName: "writeDocuments",
        txManager,
        dataSource,
      }),
    ).toThrow(TransactionalStepConfigurationError);
    expect(txManager).not.toHaveBeenCalled();
    expect(dataSource).not.toHaveBeenCalled();
  });

  it("rejects calls nested inside another step or transaction", () => {
    jest.restoreAllMocks();
    jest.spyOn(DBOS, "workflowID", "get").mockReturnValue("workflow-1");
    jest.spyOn(DBOS, "isInWorkflow").mockReturnValue(false);
    const runtime = createRuntime();

    expect(() =>
      runTransactionalStep(async () => null, {
        methodName: "writeDocuments",
        txManager: () => runtime.txManager,
        dataSource: () => runtime.dataSource,
      }),
    ).toThrow("must be called directly from a DBOS workflow body");
  });

  it.each([
    ["Connection terminated unexpectedly", "CONNECTION_CLOSED"],
    ["Client has encountered a connection error and is not queryable", "CONNECTION_CLOSED"],
    ["Query read timeout", "ETIMEDOUT"],
    ["Unknown driver defect", undefined],
  ] as const)(
    "sanitizes a driver failure and preserves its classification for %s",
    async (message, code) => {
      const runtime = createRuntime();
      const failure = await runTransactionalStep(
        async () => {
          throw new DrizzleQueryError("SELECT secret", ["parameter"], new Error(message));
        },
        {
          methodName: "writeDocuments",
          txManager: () => runtime.txManager,
          dataSource: () => runtime.dataSource,
        },
      ).catch((error: unknown) => error);
      expect(failure).toMatchObject({ message: "Database transaction failed", code });
      expect(failure).not.toHaveProperty("cause");
      expect(failure).not.toHaveProperty("query");
      expect(isTransientOperationFailure(failure)).toBe(code !== undefined);
    },
  );

  it("lets callback errors escape unchanged", async () => {
    const runtime = createRuntime();
    const expectedError = new Error("rollback this transaction");

    await expect(
      runTransactionalStep(
        async () => {
          throw expectedError;
        },
        {
          methodName: "writeDocuments",
          txManager: () => runtime.txManager,
          dataSource: () => runtime.dataSource,
        },
      ),
    ).rejects.toBe(expectedError);
  });
});

describe("@TransactionalStep", () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.spyOn(DBOS, "workflowID", "get").mockReturnValue("workflow-1");
    jest.spyOn(DBOS, "isInWorkflow").mockReturnValue(true);
  });

  it("stores independent metadata and never calls DBOS.runStep", async () => {
    const runtime = createRuntime();
    const runStep = jest.spyOn(DBOS, "runStep");

    class Subject {
      readonly txManager = runtime.txManager;
      readonly dataSource = runtime.dataSource;

      @createTransactionalStep<Subject, ScopedDatabase>({
        name: "documentsWrite",
        txManager: (self) => self.txManager,
        dataSource: (self) => self.dataSource,
      })
      async write(value: string): Promise<string> {
        return value;
      }
    }

    const metadata = Reflect.getMetadata(
      TRANSACTIONAL_STEP_METADATA_KEY,
      Subject.prototype,
      "write",
    );

    const saga = new SagaExecutionContext("workflow-1");

    await expect(sagaContextStorage.run(saga, () => new Subject().write("saved"))).resolves.toBe(
      "saved",
    );
    expect(metadata.name).toBe("documentsWrite");
    expect(runStep).not.toHaveBeenCalled();
  });
});
