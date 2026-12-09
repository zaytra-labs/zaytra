import { FilterType } from "./types";

/** Message ids with filter type names. */
export const filterTypeLabels: Record<FilterType, string> = {
  [FilterType.String]: "admin.core.filters.types.string",
  [FilterType.Number]: "admin.core.filters.types.number",
  [FilterType.Integer]: "admin.core.filters.types.number",
  [FilterType.Date]: "admin.core.filters.types.date",
  [FilterType.Boolean]: "admin.core.filters.types.boolean",
  [FilterType.Enum]: "admin.core.filters.types.enum",
  [FilterType.Relation]: "admin.core.filters.types.relation",
  [FilterType.Translatable]: "admin.core.filters.types.translatable",
  [FilterType.Locale]: "admin.core.filters.types.locale",
};
