/**
 * Postgres unique violation (`23505`) anywhere in the `cause` chain of a driver or DBOS error,
 * optionally limited to one constraint.
 */
export function isUniqueViolation(error: unknown, constraintName?: string): boolean {
  let current: unknown = error;
  const visited = new Set<unknown>();
  while (current && typeof current === "object" && !visited.has(current)) {
    visited.add(current);
    const value = current as Record<string, unknown>;
    if (
      value.code === "23505" &&
      (constraintName === undefined || value.constraint_name === constraintName)
    ) {
      return true;
    }
    current = value.cause;
  }
  return false;
}
