/** User-level error from GraphQL (`userErrors`) */
export interface IServerUserError {
  readonly field?: readonly string[] | null;
  readonly message: string;
}

export interface IMapServerErrorsOptions {
  /**
   * Explicit mapping from an error path to a form field: `"details.name": "name"`.
   * The key is the path joined with ".", or a single segment (alias: `content: "description"`).
   */
  fieldMap?: Readonly<Record<string, string>>;
  /** Form fields that errors may be written to */
  knownFields: readonly string[];
}

export interface IMappedServerErrors {
  /** Errors bound to a form field */
  fieldErrors: Array<{ field: string; message: string }>;
  /** Errors without a field or with an unknown field: shown as a banner */
  formErrors: string[];
}

function resolveField(
  path: readonly string[],
  { fieldMap = {}, knownFields }: IMapServerErrorsOptions,
): string | null {
  const joined = path.join(".");
  if (joined in fieldMap) {
    return fieldMap[joined];
  }
  if (knownFields.includes(joined)) {
    return joined;
  }
  for (let index = path.length - 1; index >= 0; index -= 1) {
    const segment = path[index];
    if (segment in fieldMap) {
      return fieldMap[segment];
    }
    if (knownFields.includes(segment)) {
      return segment;
    }
  }
  return null;
}

/**
 * Unified parsing of `userErrors`: first the full path, then segments from the end.
 * Replaces the former `map*UserErrorsToFormErrors` and the `field.at(-1)` allowlists.
 */
export function mapServerErrors(
  errors: readonly IServerUserError[],
  options: IMapServerErrorsOptions,
): IMappedServerErrors {
  const result: IMappedServerErrors = { fieldErrors: [], formErrors: [] };
  const seenFields = new Set<string>();

  for (const error of errors) {
    const field = error.field?.length ? resolveField(error.field, options) : null;
    if (field === null) {
      result.formErrors.push(error.message);
      continue;
    }
    // RHF stores one error per field: take the first one
    if (!seenFields.has(field)) {
      seenFields.add(field);
      result.fieldErrors.push({ field, message: error.message });
    }
  }

  return result;
}
