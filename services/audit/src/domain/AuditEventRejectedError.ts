export class AuditEventRejectedError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "AuditEventRejectedError";
  }
}
