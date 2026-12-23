export class RepositoryError extends Error {
  constructor(
    public readonly code:
      | "NOT_FOUND"
      | "INVALID_TRANSITION"
      | "RECOVERY_IN_PROGRESS"
      | "IDENTITY_CONFLICT"
      | "TRANSACTION_REQUIRED"
      | "EXECUTOR_RETIRED",
    message: string,
  ) {
    super(message);
    this.name = "WorkflowControlRepositoryError";
  }
}
