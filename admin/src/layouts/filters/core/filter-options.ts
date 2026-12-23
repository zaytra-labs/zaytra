import type { IFilterSchema } from "./types";

export interface IFilterOptionMatch {
  schema: IFilterSchema;
  keyPath: string[];
  /** Field name; without one, the technical dot-separated path, for example `main_category.id`. */
  label: string;
}

/** Schemas along a nested key path; the path stops at the first non-existent key. */
export function resolveFilterPath(schemas: IFilterSchema[], path: string[]): IFilterSchema[] {
  const result: IFilterSchema[] = [];
  let level = schemas;
  for (const key of path) {
    const schema = level.find((item) => item.key === key);
    if (!schema?.children?.length) {
      break;
    }
    result.push(schema);
    level = schema.children;
  }
  return result;
}

/** Translates the message id of a field name. */
export type FormatFilterLabel = (id: string) => string;

/**
 * Name of a filter: the translated names along its path, or the snake_case key path, for example
 * `owner.email`, when a schema on the path has no name.
 */
export function formatFilterPathLabel(
  schema: IFilterSchema,
  parents: IFilterSchema[],
  formatLabel?: FormatFilterLabel,
): string {
  const path = [...parents, schema];
  const names = path.flatMap((item) => (item.label ? [item.label] : []));
  return formatLabel && names.length === path.length
    ? names.map(formatLabel).join(" / ")
    : path.map((item) => item.key).join(".");
}

/** Flat list of filters: selectable nodes and their nested filters. */
export function flattenFilterOptions(
  schemas: IFilterSchema[],
  locale: string,
  formatLabel?: FormatFilterLabel,
): IFilterOptionMatch[] {
  const options: IFilterOptionMatch[] = [];
  const visit = (level: IFilterSchema[], parents: IFilterSchema[]) => {
    for (const schema of level) {
      if (schema.operators.length) {
        options.push({
          schema,
          keyPath: [...parents, schema].map((item) => item.key),
          label: formatFilterPathLabel(schema, parents, formatLabel),
        });
      }
      if (schema.children?.length) {
        visit(schema.children, [...parents, schema]);
      }
    }
  };
  visit(schemas, []);
  return options.toSorted((a, b) => a.label.localeCompare(b.label, locale));
}

/** Flat list items whose name or technical path contains the entered text. */
export function filterOptionMatches(
  options: IFilterOptionMatch[],
  query: string,
  locale: string,
): IFilterOptionMatch[] {
  const needle = query.trim().toLocaleLowerCase(locale);
  if (!needle) {
    return [];
  }
  return options.filter((option) =>
    [option.label, option.keyPath.join(".")].some((text) =>
      text.toLocaleLowerCase(locale).includes(needle),
    ),
  );
}

/** Flat list filters whose path contains the entered text. */
export function matchFilterOptions(
  schemas: IFilterSchema[],
  query: string,
  locale: string,
): IFilterOptionMatch[] {
  return query.trim()
    ? filterOptionMatches(flattenFilterOptions(schemas, locale), query, locale)
    : [];
}
