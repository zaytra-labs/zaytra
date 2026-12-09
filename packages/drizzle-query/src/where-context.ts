import { InvalidFilterError } from "./errors.js";
import { isOperator } from "./operators.js";
import { isPlainRecord } from "./subquery.js";

/** Shared classification for normalization, mappers and SQL. */
export function classifyFieldFilter(
  value: unknown,
  hasJoin: boolean,
  path: string,
): "scalar" | "operators" | "join" {
  if (!isPlainRecord(value)) {
    return "scalar";
  }
  const keys = Object.keys(value);
  const comparisons = keys.filter(isOperator);
  if (hasJoin && comparisons.length === 0) {
    return "join";
  }
  if (comparisons.length !== keys.length) {
    const invalid = keys.find((key) => !isOperator(key));
    throw new InvalidFilterError(
      invalid ? `${path}.${invalid}` : path,
      hasJoin ? "Cannot mix column operators and nested where" : "Expected scalar field operators",
    );
  }
  return "operators";
}
