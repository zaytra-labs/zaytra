# List filters

The module describes filters with a schema, stores the selected filters with AND/OR connectives,
shows them in `FilterWidget` and builds a GraphQL `where` condition from them. The normative
behavior is in `specs/canonical/shared/admin-filter-expression.md`.

## Structure

```
src/layouts/filters/
├── core/          # no React: types, operators, value model, expression and its compilation
├── components/
│   ├── filter-widget/     # FilterWidget and its parts
│   └── relation-control/  # RelationControl and RelationControlsProvider
├── hooks/         # useFilters
└── utils/         # building GraphQL conditions and transformers
```

`core/` does not depend on React or the UI kit. Components depend on the `zaytra/admin` UI kit
(shadcn/ui) and react-intl. The module does not import domain code: relation controls are passed via
`RelationControlsProvider`.

## Schema

```ts
import { FilterOperator, FilterType, enumOperators, type IFilterSchema } from "@/layouts/filters";

export const filterSchema: IFilterSchema[] = [
  {
    key: "status",
    label: "admin.system.users.filters.status",
    description: "admin.system.users.filters.statusDescription",
    type: FilterType.Enum,
    operators: enumOperators,
    payloadKey: "status",
    options: [{ label: "admin.system.users.status.active", value: "ACTIVE" }],
  },
  {
    key: "owner",
    type: FilterType.Relation,
    operators: [],
    payloadKey: "owner",
    children: [
      {
        key: "email",
        type: FilterType.String,
        operators: [FilterOperator.ILike],
        payloadKey: "owner.email",
      },
    ],
  },
];
```

- `label`, `description` and `options[].label` are message ids. A filter is shown under the `label`
  of each level joined with `/`. When a level has no `label`, the whole filter is shown under its
  key path, for example `owner.email`. When `description` is not set, the standard description uses
  the same name.
- `operators[0]` is the operator of a new filter.
- `children` group nested filters, and the node's name becomes the prefix of their names. A node
  with `children` and operators is itself selectable (`owner`); a node with empty `operators` serves
  only as a section.
- `payloadKey` is the dot-separated field path in GraphQL `where`. `owner.name` gives
  `{ owner: { name: … } }`. A list relation is specified with the `_some` quantifier:
  `roles._some.name`. Other quantifiers in the path are not allowed; list relations come before
  single relations and fields.
- `key` expresses a user-facing concept, not a physical API field or storage unit: `file.size` may
  use `payloadKey: "file.sizeBytes"`. Use `snake_case` for keys, unique among sibling schemas; a dot
  separates path levels and is not part of an individual `key`. Keys of `Boolean` filters start with
  `is_` (for example, `is_published`); quantity keys name the quantity without a `_count` suffix
  (for example, `total_on_hand`). `payloadKey` keeps the API field name in that case. Keys of `Date`
  filters start with `date_` and name the event: `date_created`, `date_updated`, `date_published`.
- `relation` is the relation kind of an entity selection filter: `{ kind: "single", required? }` or
  `{ kind: "many", mode? }`. For a single relation `payloadKey` points to the identifier
  (`owner.id`, `ownerId`); for a list relation, to the identifier inside the last relation
  (`roles._some.id`). The `element` mode (default) applies all filters of the relation to one
  element, `membership` checks each filter separately (roles, tags). Operators are defined by
  `getRelationOperators(relation)`.
- `fixed: true` means the user cannot remove the filter; only code can remove it.
- `entity` on a `Relation` selects the control from `RelationControlsProvider`.

## Value model

```ts
interface IFilterValue {
  id: string; // stable token id
  keyPath: string[]; // path to the schema
  operator: FilterOperator;
  value: FilterScalar[]; // string | number | boolean | null
  link?: "and" | "or"; // connective with the previous filter, and by default
}

interface IResolvedFilter extends IFilterValue {
  schema: IFilterSchema;
  parents: IFilterSchema[]; // sections from the root to the parent; empty for the root
}
```

The state stores only the user's choice. The name, type and `payloadKey` are taken from the schema
via `resolveFilters(values, schema)`; filters whose path is missing from the schema or points to a
node without operators are dropped. A token has the same name as in autocomplete; the name is built
by `formatFilterPathLabel`.

`value` is always an array. Single-value operators use at most one element; `In` and `NotIn` use a
list; `Exists` and `NotExists` have no value. Formats by type:

| Type                               | Value                                                  |
| ---------------------------------- | ------------------------------------------------------ |
| `String`, `Translatable`, `Locale` | text; leading and trailing spaces are removed on apply |
| `Number`, `Integer`                | `number`                                               |
| `Date`                             | preset `relative:7d` or a calendar date `YYYY-MM-DD`   |
| `Boolean`                          | `true` / `false`                                       |
| `Enum` and any type with `options` | `options[].value` values                               |
| `Relation`                         | entity IDs                                             |

`createFilterValue(schema, keyPath)` creates a filter with a new `id`. Any single choice gets the
first option (`getDefaultFilterValue`): `options`, `Boolean` (see `getFilterOptions`) or the first
relative `Date` period. With multiple choice and for other types the value stays empty. When the
operator changes to a single-value one, `getValueForOperator` keeps the first value and fills an
empty filter with the default value. To read values, use `getFilterValues`, `getFirstFilterValue`
and `isEmptyFilterValue`.

## useFilters

```tsx
const { filters, widgetProps, setFilters, addFilter, removeFilter, updateFilter, reset } =
  useFilters({ schema: filterSchema, initialFilters, onChange });

<FilterWidget {...widgetProps} searchProps={{ searchValue, onChangeSearchValue }} />;
```

- `filters` is `IResolvedFilter[]` for building the query.
- `widgetProps.value` is the original `IFilterValue[]`.
- `removeFilter` and `updateFilter` take the filter `id`. `removeFilter` removes the connective
  before the filter, and for the first filter the connective after it (`removeFilterValue`).
- Several consecutive calls in one handler are applied sequentially.
- `initialFilters` are read once on mount; `reset` returns to them.

List pages usually use `usePageConfig` from `@/hooks`: it calls `useFilters`, synchronizes filters,
search, sorting and page size with the URL, and builds `where`.

## FilterWidget

```tsx
<FilterWidget
  options={filterSchema}
  value={values}
  onChange={setValues}
  searchProps={{ searchValue, onChangeSearchValue }}
/>
```

| Prop               | Type                              | Required | Description                            |
| ------------------ | --------------------------------- | -------- | -------------------------------------- |
| `options`          | `IFilterSchema[]`                 | yes      | Available filters                      |
| `value`            | `IFilterValue[]`                  | yes      | Selected filters                       |
| `onChange`         | `(value: IFilterValue[]) => void` | yes      | New list of filters                    |
| `searchProps`      | `IFilterWidgetSearchProps`        | no       | Text search; unavailable without it    |
| `logicalOperators` | `boolean`                         | no       | AND/OR connectives; `false` by default |
| `error`            | `string \| null`                  | no       | Message id of the filter error         |

### Behavior

- Until any filter or text search has been added (non-removable filters are not counted), focusing
  or clicking the input field opens a popover with a flat list of all filters, each with its type
  and description. After something has been added, the popover does not open on focus; autocomplete
  appears after at least one character is typed (leading and trailing spaces are ignored).
- Typing text switches the popover to autocomplete. Matches are searched by the filter names and the
  technical key paths, including nested filters (`owner.email`), and show the filter type.
- Clicking the left part of a token opens the filter-replacement autocomplete, already narrowed by
  the displayed path of the current filter; the current item is highlighted. This part has the
  `pointer` cursor: a click moves focus to the field and puts the caret at the end, without letting
  the mouse choose a position inside the text. Further typing changes the query, and clearing the
  field shows all available filters.
- The description under the filter name explains which records will remain after the condition is
  applied. If the schema has no `description`, the widget shows a generic explanation based on the
  key path of the field or relation.
- The first autocomplete item is "Text search" with the entered text. Without `searchProps` the item
  is unavailable. Choosing it again replaces the previous search: the old token is removed and the
  new one goes after all current filters.
- Choosing text search adds a token with the text in quotes. Filters added after it are shown after
  the token; when a filter before the token is removed, the token keeps its position. A search set
  externally or restored from the URL is shown after all filters.
- Changes to the search text are applied on Enter or on blur. Deleting all of the text removes the
  search. `onChangeSearchValue` receives the text without the outer quotes and without leading and
  trailing spaces (`trim()`). A filter's text value is also trimmed on blur and on Enter.
- A new filter gets focus in the value control; for dates and lists the dropdown opens immediately,
  for relations with an entity picker the selection modal opens. Filters restored from the URL do
  not take focus.
- List and relation values are shown in one `FilterValueTrigger` container: with no value, a field
  with `""`; with a value, the first two tags joined by `or`, the rest as a `+N` tag, and the full
  names of hidden values are shown in a tooltip (`[A] or [B] or [+3]`). Labels longer than 20
  characters are cropped in the middle (`Very...name`), and the full text is shown in a tooltip.
  Shared components: `FilterValueTags`, `FilterValueTag`, `FilterValueSeparator`,
  `FilterValueTrigger`.
- List options (`options`, `Boolean`, relative `Date` periods) are chosen in a menu
  (`FilterOptionsDropdown`). With single choice the selected item is marked and choosing closes the
  menu. With multiple choice the items have checkboxes and the menu stays open. Relations are chosen
  in the entity picker window.
- An empty or unselected value of any type is shown as `""`. The value text (input, number, date,
  choice, relation) and tags are colored `colorPrimary`. Tags are transparent, with a
  `colorPrimaryBg` background on hover. Value fields (input, number, date, choice) are highlighted
  with the same background on hover and focus; an empty relation is the same input field with `""`;
  for a filled relation only the tags are highlighted.
- The operator is always colored `colorText`, without a focus ring or click wave; hover and focus of
  a changeable operator are highlighted with a `colorFillTertiary` background, like the filter field
  on the left.
- Editable value fields on the right show the `pointer` cursor. A click focuses the field and puts
  the caret at the end of the text; the mouse cannot choose a position inside the text. Value and
  relation selection controls keep their own behavior.
- With multiple choice all values can be deselected; an empty filter adds no condition to the query.
- After a value is applied, focus moves to the filter search field: Enter in a text or number field,
  choosing a single-list option, a relative period or an exact date, confirming a relation choice.
  Enter in the text search token also moves focus to the search field. With multiple choice the list
  stays open for choosing further values.

- An `AND` / `OR` connective (`filter-link`) is shown between adjacent filters and the text search
  token; a new element is added with the `AND` connective, and a click toggles it. AND binds tighter
  than OR; there are no parentheses. Non-removable filters do not take part in connectives. The
  search position and its connective are saved in the URL. Without `logicalOperators` the
  connectives are hidden and all filters are combined with AND.
- `error` highlights the filter bar and shows the message (`filter-error`).

### Keyboard

The input field implements the WAI-ARIA combobox pattern: focus stays in the field, and the active
item is set via `aria-activedescendant`.

| Key                               | Action                                                                   |
| --------------------------------- | ------------------------------------------------------------------------ |
| `↓` / `↑`                         | Next / previous available item                                           |
| `Enter`                           | Choose the active item; in autocomplete without one, the first available |
| `Escape`                          | Close the popover                                                        |
| `Backspace` (empty field)         | Focus the previous token                                                 |
| `Backspace` / `Delete` on a token | Remove the filter (except `fixed`) and return focus to the field         |

The filter bar uses roving focus: Tab reaches only the filter input field; token parts, connectives
and the search token have `tabIndex={-1}` and are reachable with arrow keys. Cursor stops are marked
with `data-filter-stop` and traversed in DOM order (`filter-navigation.ts`): filter field, operator
(if there is more than one), value, remove button, connective, search token, input field. For list
and relation values with selected values, each tag is a stop, including `+N`; focus highlights the
tag the same way as hover and shows a tooltip with the full name. The `×` remove button is the last
stop of a token: `Enter` or Space on it removes the filter.

Text fields (filter field, input, number, price, exact date, search token) are wrapped in
`FilterFieldStop` (`data-filter-field`): an arrow focuses the wrapper and the field is highlighted
as on hover, but the text is not edited. `Enter` or Space moves focus into the nested input with the
caret at the end, like a mouse click. Focused parts of the bar are highlighted with a background,
without a focus ring.

| Key                                       | Action                                                              |
| ----------------------------------------- | ------------------------------------------------------------------- |
| `←` / `→` on a selected element           | Previous / next part of the bar                                     |
| `Enter` / `Space` on a selected field     | Start editing, caret at the end                                     |
| `←` / `→` while editing                   | Caret; from the text edge, the adjacent part of the bar             |
| `Escape` while editing                    | Select the field (an open list is closed first)                     |
| `Escape` on a selected token part         | Select the whole token                                              |
| `Enter` / `→` on a selected token         | Go to the token's filter field                                      |
| `←` on a selected token                   | Go to the part before the token                                     |
| `↓` / `Enter` / `Space` on the operator   | Open the operator menu; after choosing, focus stays on the operator |
| `↓` / `Enter` / `Space` on a value or tag | Open the value menu; Escape in the menu returns focus to the value  |
| `Space` / `Enter` on a connective         | Toggle `AND` / `OR`                                                 |

In the filter input field, entering from the left puts the caret at the start of the text, and from
the right at the end. Arrows with `Shift`, `Alt`, `Ctrl` and `Meta` are left to the browser. Events
from portals (menu, calendar) do not trigger navigation; fields with their own key handling
(`FilterKeyControl`, `SearchToken`) pass only `←` / `→` and `Escape` with a closed list on to the
bar.

### Test identifiers

`search-input`, `filter-option-<payloadKey>`, `filter-autocomplete`, `filter-raw-search`,
`filter-autocomplete-option-<payloadKey>`, `filter-raw-search-input`, `filter-badge-<payloadKey>`,
`filter-badge-value-<payloadKey>`, `filter-badge-remove-<payloadKey>`, `filter-relative-date`,
`filter-absolute-date`, `filter-link`, `filter-error`.

## Dates

The date control first offers relative values: 1 hour, 24 hours, 7, 14 and 30 days ago. The preset
is stored in the state and the URL as a key and is computed relative to the current moment when the
condition is built, without rounding to the start of the day. The "Exact date" item switches the
field to a calendar; the date is shown in the current locale's field order and stored as
`YYYY-MM-DD`. An exact date is compared by calendar days: `Gt` means from the start of the next day,
`Lte` means up to the start of the next day, `Eq` means within the day.

## Relations

A `Relation` filter shows the control registered for `schema.entity`:

```tsx
<RelationControlsProvider controls={{ role: RoleRelationControl }}>
  {children}
</RelationControlsProvider>
```

The application's controls are listed in `src/registry/relation-controls.ts` and wired up in
`ClientLayoutResolver`. A control receives `IRelationControlProps` (`value: string[]`, `onChange`,
`isMultiple`, `entity`, `autoFocus`, `variant`). For entities with an entity picker use
`createEntityPickerRelationControl(useLabels)` from
`@/shared/components/entity-picker-modal/entity-picker-relation-control`: the `useLabels(ids)` hook
returns the names of the selected records. Without a registered control, a disabled field with the
entity name is shown.

## Building the GraphQL condition

```ts
const { where, error } = buildFilterWhere<ApiFileWhereInput>(filters, {
  transformers: fileFilterTransformers,
  conditions: searchCondition ? [searchCondition] : [],
  logicalOperators: true,
});
```

Building takes three steps:

1. Each filter becomes a `FilterNode` (`createDefaultFilterNode` or a transformer): `scope` is the
   list relations from `payloadKey`, `path` is the path to the field, `condition` is the field
   condition, `not` is the negation of the condition, `negated` is the negation of the last list
   relation (`_none`), `membership` is a relation in `membership` mode.
2. Filters and the text search with connectives form a `FilterExpr`, an OR of AND groups
   (`buildFilterExpr`).
3. `compileFilterExpr` builds `where` by the single-element rule: all conditions on an `element`
   relation refer to one of its elements, OR on a single relation stays inside `_some`, mixed OR is
   expanded into branches, `membership` and `_none` nodes are checked separately, and repeated
   conditions are combined via `_and`. The result is deterministic: reordering AND/OR operands gives
   a byte-for-byte identical `where`.

Non-removable filters and `conditions` (picker restrictions) are added as separate elements of the
top-level `_and`. The result is checked against the `@zaytra/drizzle-query/limits` limits and the
`MAX_AND_GROUPS` limit (16 AND groups per level). On a violation or an invalid value, `error`
(`FilterExpressionError`) is returned, and `usePageConfig` keeps the last valid `where` and passes
the message to `FilterWidget`. While there has been no valid `where` yet (for example, invalid
filters from the URL), `usePageConfig` returns `skipQuery: true` and the list query is not executed.

Without `logicalOperators` (an API without `_and`, `_or`, `_not`), filters, search and additional
conditions are merged into one flat object; a repeated field or a negation produces a `logical`
error.

Default conversion by schema type:

- negative operators (`NotEq`, `NotIn`, `NotLike`, `NotILike`, `IsNot`) are built as `not` of the
  positive condition and include `NULL` values; `_neq`, `_notIn`, `_notContains*` are not generated;
- `Boolean` uses `_eq`; dates use a range via `buildGraphqlDateTimeFilter`; text is trimmed;
- relations follow `relation`: a single "Is not one of" is `_not` of "Is one of", "Exists" / "Does
  not exist" are `_isNot` / `_is: null`; a list "Is not one of" and "Does not exist" are `_none`.

A transformer is selected by `schema.payloadKey` and returns a node, not a `where`:

```ts
// null means skip, undefined means default
type FilterTransformer = (filter: IResolvedFilter) => FilterNode | null | undefined;
```

A node at the schema path is built by `createFilterNode(filter, condition, { not })`; building the
nested object by hand is not allowed. A ready-made transformer: `createStartsWithTransformer()`, a
prefix search over several values via `_or` inside the field condition.

## Operators

Presets: `numberOperators`, `stringOperators`, `dateOperators`, `enumOperators`, `booleanOperators`,
`translatableOperators`, `localeOperators`. Relation operators come from
`getRelationOperators(relation)`: "Is one of", "Is not one of", and, except for a required single
relation, `Exists` ("Exists") and `NotExists` ("Does not exist").
`getOperatorDisplay(operator, type)` returns the operator label in the token, and
`sortOperatorsForDisplay` returns the order of the operator menu items. `Between` has no value
control.
