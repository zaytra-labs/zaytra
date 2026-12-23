import type { z } from "zod";

/** Validate before entering the durable write step. Exceptions inside it must still roll back. */
export function inputErrors(schema: z.ZodType, input: unknown) {
  const result = schema.safeParse(input);
  return result.success
    ? []
    : result.error.issues.map((issue) => ({
        code: "INVALID_INPUT",
        message: issue.message,
        field: issue.path.map(String),
      }));
}
