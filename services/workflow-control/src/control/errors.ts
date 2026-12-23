export class ControlError extends Error {
  constructor(
    readonly code: string,
    message = code,
  ) {
    super(message);
  }
}
/** The command was rejected before an attempt to send it to the executor. */
export class CommandNotSentError extends Error {}
