import type { IFilterSchema } from "./types";

export interface IFilterOptionMatch {
  schema: IFilterSchema;
  keyPath: string[];
  /** Technical dot-separated path, for example `main_category.id`. */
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

/** Schema key path in snake_case, for example `owner.email`. */
export function formatFilterPathLabel(schema: IFilterSchema, parents: IFilterSchema[]): string {
  return [...parents, schema].map((item) => item.key).join(".");
}

/** Flat list of filters: selectable nodes and their nested filters. */
export function flattenFilterOptions(
  schemas: IFilterSchema[],
  locale: string,
): IFilterOptionMatch[] {
  const options: IFilterOptionMatch[] = [];
  const visit = (level: IFilterSchema[], parents: IFilterSchema[]) => {
    for (const schema of level) {
      if (schema.operators.length) {
        options.push({
          schema,
          keyPath: [...parents, schema].map((item) => item.key),
          label: formatFilterPathLabel(schema, parents),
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

/** Flat list items whose path contains the entered text. */
export function filterOptionMatches(
  options: IFilterOptionMatch[],
  query: string,
  locale: string,
): IFilterOptionMatch[] {
  const needle = query.trim().toLocaleLowerCase(locale);
  if (!needle) {
    return [];
  }
  return options.filter((option) => option.label.toLocaleLowerCase(locale).includes(needle));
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
