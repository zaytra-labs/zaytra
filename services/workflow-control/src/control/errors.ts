import { GraphQLError } from "graphql";
export class ControlError extends GraphQLError {
  constructor(
    readonly code: string,
    readonly statusCode = 400,
    message = code,
  ) {
    super(message, { extensions: { code, http: { status: statusCode } } });
  }
}
/** The command was rejected before an attempt to send it to the executor. */
export class CommandNotSentError extends Error {}
