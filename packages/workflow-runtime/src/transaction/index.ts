export {
  createTransactionalStep,
  inTransactionalStep,
  TRANSACTIONAL_STEP_METADATA_KEY,
  type TransactionalStepMetadata,
} from "./decorators.js";
export { TransactionalStepConfigurationError } from "./errors.js";
export {
  runTransactionalStep,
  type RunTransactionalStepOptions,
  type TransactionManagerLike,
} from "./runTransactionalStep.js";
import {
  DrizzleDataSource as DBOSDrizzleDataSource,
  type TransactionConfig,
} from "@dbos-inc/drizzle-datasource";

export const DrizzleDataSource = DBOSDrizzleDataSource;
export type DrizzleDataSource<CT = never> = DBOSDrizzleDataSource<CT>;
export type { TransactionConfig };
