import { AuthorizationError } from "@zaytra/service-runtime";
import { TypeAuthorizationError } from "@zaytra/graphql-resolver";
import { ZodError } from "zod";

export interface AppsUserError {
  readonly message: string;
  readonly field: readonly string[] | null;
  readonly code: string;
}

export class AppsUserInputError extends Error {
  constructor(
    message: string,
    readonly field: readonly string[],
    readonly code = "INVALID_INPUT",
  ) {
    super(message);
    this.name = "AppsUserInputError";
  }
}

export function isAppsUserFacingError(error: unknown): boolean {
  return (
    error instanceof ZodError ||
    error instanceof AuthorizationError ||
    error instanceof TypeAuthorizationError ||
    error instanceof AppsUserInputError
  );
}

export function toAppsUserErrors(
  error: unknown,
  fieldPrefix: readonly string[] = ["input"],
): AppsUserError[] {
  if (error instanceof ZodError) {
    return error.issues.map((issue) => ({
      message: issue.message,
      field: [...fieldPrefix, ...issue.path.map(String)],
      code: "INVALID_INPUT",
    }));
  }
  if (error instanceof AuthorizationError || error instanceof TypeAuthorizationError) {
    return [
      {
        message: "Access denied",
        field: null,
        code: "FORBIDDEN",
      },
    ];
  }
  if (error instanceof AppsUserInputError) {
    return [{ message: error.message, field: error.field, code: error.code }];
  }
  throw error;
}
