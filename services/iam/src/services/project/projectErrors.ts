import type { z } from "zod";

export function failure(code: string, message: string, field: string[] | null) {
  return { projectId: null, applied: false, userErrors: [{ code, message, field }] };
}
export function invalidIdentity(error: z.ZodError, prefix: readonly string[]) {
  return {
    projectId: null,
    applied: false,
    userErrors: error.issues.map((issue) => ({
      code: "INVALID_INPUT",
      message: issue.message,
      field: [...prefix, ...issue.path.map(String)],
    })),
  };
}
export function notFound() {
  return failure("NOT_FOUND", "Project not found", ["projectId"]);
}
export function nameTaken(prefix: readonly string[]) {
  return failure("DUPLICATE_VALUE", "A project with this name already exists", [...prefix, "name"]);
}
