import { describe, expect, it } from "vitest";
import { FilterOperator, FilterType } from "./types";
import type { IFilterSchema, IFilterValue } from "./types";
import {
  filterBarReducer,
  getNextActiveIndex,
  getSearchPosition,
  initialFilterBarState,
} from "./filter-bar-state";
import {
  flattenFilterOptions,
  formatFilterPathLabel,
  matchFilterOptions,
  resolveFilterPath,
} from "./filter-options";
import {
  createFilterValue,
  getFirstFilterValue,
  getValueForOperator,
  resolveFilters,
} from "./filter-value";
import { cropLabelMiddle } from "./crop-label";
import { getOperatorDisplay, sortOperatorsForDisplay } from "./operators";
import { stringOperators } from "./constants";

const schema: IFilterSchema[] = [
  {
    key: "status",
    type: FilterType.Enum,
    operators: [FilterOperator.In],
    payloadKey: "status",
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
      {
        key: "name",
        type: FilterType.String,
        operators: [FilterOperator.ILike],
        payloadKey: "owner.name",
      },
    ],
  },
];

const selectableParentSchema: IFilterSchema[] = [
  {
    key: "member",
    type: FilterType.Relation,
    operators: [FilterOperator.In],
    payloadKey: "members._some.id",
    relation: { kind: "many" },
    entity: "member",
    children: [
      {
        key: "quota",
        type: FilterType.Number,
        operators: [FilterOperator.Gt],
        payloadKey: "members._some.quota.max",
      },
    ],
  },
];

const value = (id: string): IFilterValue => ({
  id,
  keyPath: ["status"],
  operator: FilterOperator.In,
  value: [],
});

describe("filter values", () => {
  it("creates an empty value with the first operator and a unique id", () => {
    const first = createFilterValue(schema[0], ["status"]);
    const second = createFilterValue(schema[0], ["status"]);
    expect(first).toMatchObject({ keyPath: ["status"], operator: FilterOperator.In, value: [] });
    expect(first.id).not.toBe(second.id);
  });

  it("prefills only single-select filters with the first option", () => {
    const enumSchema = {
      ...schema[0],
      options: [
        { label: "a", value: "A" },
        { label: "b", value: "B" },
      ],
    };
    expect(createFilterValue(enumSchema, ["status"]).value).toEqual([]);
    const booleanSchema = { ...schema[0], type: FilterType.Boolean };
    expect(createFilterValue(booleanSchema, ["status"]).value).toEqual([]);
    expect(
      createFilterValue({ ...enumSchema, operators: [FilterOperator.Eq] }, ["status"]).value,
    ).toEqual(["A"]);
  });

  it("prefills single-select dates with the first relative preset", () => {
    const dateSchema = { ...schema[0], type: FilterType.Date, operators: [FilterOperator.Gt] };
    expect(createFilterValue(dateSchema, ["status"]).value).toEqual(["relative:1h"]);
  });

  it("keeps one value or prefills the default when switching to a single operator", () => {
    const enumSchema = {
      ...schema[0],
      options: [
        { label: "a", value: "A" },
        { label: "b", value: "B" },
      ],
    };
    expect(getValueForOperator({ schema: enumSchema, value: [] }, FilterOperator.Eq)).toEqual([
      "A",
    ]);
    expect(
      getValueForOperator({ schema: enumSchema, value: ["B", "A"] }, FilterOperator.Eq),
    ).toEqual(["B"]);
    expect(
      getValueForOperator({ schema: enumSchema, value: ["B", "A"] }, FilterOperator.In),
    ).toEqual(["B", "A"]);
  });

  it("crops long labels in the middle", () => {
    expect(cropLabelMiddle("Short")).toBe("Short");
    expect(cropLabelMiddle("Very long tag name", 13)).toBe("Very...name");
    expect(cropLabelMiddle("abcdefghijklmnopqrstuvwxyz").length).toBe(20);
  });

  it("resolves nested schemas and drops unknown paths", () => {
    const resolved = resolveFilters(
      [
        { ...value("a"), keyPath: ["owner", "email"] },
        { ...value("b"), keyPath: ["missing"] },
      ],
      schema,
    );
    expect(resolved).toHaveLength(1);
    expect(resolved[0].schema.payloadKey).toBe("owner.email");
    expect(resolved[0].parents).toEqual([schema[1]]);
  });

  it("resolves root filters without parents and drops references to sections", () => {
    const resolved = resolveFilters(
      [
        { ...value("a"), keyPath: ["status"] },
        { ...value("b"), keyPath: ["owner"] },
        { ...value("c"), keyPath: ["owner", "email", "deeper"] },
      ],
      schema,
    );
    expect(resolved.map((filter) => filter.id)).toEqual(["a"]);
    expect(resolved[0].parents).toEqual([]);
  });

  it("resolves a selectable parent and its nested filter", () => {
    const resolved = resolveFilters(
      [
        { ...value("member"), keyPath: ["member"] },
        { ...value("quota"), keyPath: ["member", "quota"] },
      ],
      selectableParentSchema,
    );
    expect(
      resolved.map(({ schema, parents }) => ({ payloadKey: schema.payloadKey, parents })),
    ).toEqual([
      { payloadKey: "members._some.id", parents: [] },
      { payloadKey: "members._some.quota.max", parents: [selectableParentSchema[0]] },
    ]);
  });

  it("skips empty entries when reading the first value", () => {
    expect(getFirstFilterValue({ value: ["", null, "x"] })).toBe("x");
    expect(getFirstFilterValue({ value: [] })).toBeUndefined();
  });
});

describe("filter options", () => {
  it("matches technical labels including nested paths", () => {
    expect(matchFilterOptions(schema, "mail", "en")).toEqual([
      { schema: schema[1].children![0], keyPath: ["owner", "email"], label: "owner.email" },
    ]);
    expect(matchFilterOptions(schema, "  ", "en")).toEqual([]);
    // Sections are not included in the list, but their name takes part in the search.
    expect(matchFilterOptions(schema, "own", "en").map((m) => m.label)).toEqual([
      "owner.email",
      "owner.name",
    ]);
  });

  it("formats the key path of a nested filter as dotted snake_case", () => {
    expect(formatFilterPathLabel(schema[1].children![1], [schema[1]])).toBe("owner.name");
    expect(formatFilterPathLabel(schema[0], [])).toBe("status");
    expect(formatFilterPathLabel({ ...schema[0], key: "primary_owner" }, [])).toBe("primary_owner");
  });

  it("flattens leaves of all sections sorted by the technical path", () => {
    expect(
      flattenFilterOptions(schema, "en").map(({ keyPath, label }) => ({ keyPath, label })),
    ).toEqual([
      { keyPath: ["owner", "email"], label: "owner.email" },
      { keyPath: ["owner", "name"], label: "owner.name" },
      { keyPath: ["status"], label: "status" },
    ]);
  });

  it("lists a selectable parent alongside its nested filter", () => {
    expect(flattenFilterOptions(selectableParentSchema, "en").map(({ label }) => label)).toEqual([
      "member",
      "member.quota",
    ]);
  });

  it("resolves the nested path", () => {
    expect(resolveFilterPath(schema, ["owner"]).map((s) => s.key)).toEqual(["owner"]);
    expect(resolveFilterPath(schema, ["status"])).toEqual([]);
  });
});

describe("operators", () => {
  it("offers text comparisons in menu order while keeping contains as the default", () => {
    expect(stringOperators[0]).toBe(FilterOperator.ILike);
    expect(sortOperatorsForDisplay(stringOperators, FilterType.String)).toEqual([
      FilterOperator.Eq,
      FilterOperator.NotEq,
      FilterOperator.ILike,
      FilterOperator.NotILike,
      FilterOperator.StartsWith,
      FilterOperator.NotStartsWith,
      FilterOperator.EndsWith,
      FilterOperator.NotEndsWith,
    ]);
    expect(
      sortOperatorsForDisplay(stringOperators, FilterType.String).map((operator) =>
        getOperatorDisplay(operator, FilterType.String),
      ),
    ).toEqual([
      { literal: "is" },
      { literal: "is not" },
      { literal: "contains" },
      { literal: "does not contain" },
      { literal: "starts with" },
      { literal: "does not start with" },
      { literal: "ends with" },
      { literal: "does not end with" },
    ]);
  });

  it("displays operator literals without localization", () => {
    expect(getOperatorDisplay(FilterOperator.Gt, FilterType.Date)).toEqual({
      literal: "is after",
    });
    expect(getOperatorDisplay(FilterOperator.Gt, FilterType.Number)).toEqual({ literal: ">" });
    expect(getOperatorDisplay(FilterOperator.Eq, FilterType.Number)).toEqual({
      literal: "is",
    });
    expect(getOperatorDisplay(FilterOperator.NotExists, FilterType.Relation)).toEqual({
      literal: "none",
    });
    expect(
      getOperatorDisplay(FilterOperator.NotIn, FilterType.Relation, {
        relation: { kind: "many" },
        payloadKey: "members._some.grants._some.organizationId",
      }),
    ).toEqual({
      literal: "has an item without",
    });
  });

  it("orders comparison operators except for dates", () => {
    const operators = [FilterOperator.Gt, FilterOperator.Eq, FilterOperator.Lte];
    expect(sortOperatorsForDisplay(operators, FilterType.Number)).toEqual([
      FilterOperator.Eq,
      FilterOperator.Lte,
      FilterOperator.Gt,
    ]);
    expect(sortOperatorsForDisplay(operators, FilterType.Date)).toBe(operators);
  });
});

describe("filter bar state", () => {
  it("positions the search token by anchor and survives external changes", () => {
    const filters = [value("a"), value("b")];
    expect(getSearchPosition({ kind: "end" }, filters)).toBe(2);
    expect(getSearchPosition({ kind: "after", id: null }, filters)).toBe(0);
    expect(getSearchPosition({ kind: "after", id: "a" }, filters)).toBe(1);
    expect(getSearchPosition({ kind: "after", id: "gone" }, filters)).toBe(2);
  });

  it("moves the search anchor back when its filter is removed", () => {
    const applied = filterBarReducer(initialFilterBarState, {
      type: "searchApplied",
      afterId: "b",
    });
    const removed = filterBarReducer(applied, { type: "filterRemoved", id: "b", previousId: "a" });
    expect(removed.searchAnchor).toEqual({ kind: "after", id: "a" });
    const unrelated = filterBarReducer(removed, {
      type: "filterRemoved",
      id: "x",
      previousId: null,
    });
    expect(unrelated).toBe(removed);
  });

  it("closes and resets the query when a filter is added", () => {
    let state = filterBarReducer(initialFilterBarState, { type: "setQuery", query: "cust" });
    state = filterBarReducer(state, { type: "setActive", index: 1 });
    state = filterBarReducer(state, { type: "filterAdded", id: "new" });
    expect(state).toMatchObject({
      open: false,
      activeIndex: -1,
      query: "",
      autoFocusId: "new",
    });
  });

  it("keeps the search draft until it is committed or removed", () => {
    let state = filterBarReducer(initialFilterBarState, { type: "searchDraftChanged", text: "x" });
    expect(state.searchDraft).toBe("x");
    state = filterBarReducer(state, { type: "searchDraftCommitted" });
    expect(state.searchDraft).toBeNull();
    state = filterBarReducer(state, { type: "searchApplied", afterId: null });
    state = filterBarReducer(state, { type: "searchRemoved" });
    expect(state.searchAnchor).toEqual({ kind: "end" });
  });

  it("cycles through enabled items", () => {
    const enabled = [false, true, true];
    expect(getNextActiveIndex(-1, 1, enabled)).toBe(1);
    expect(getNextActiveIndex(-1, -1, enabled)).toBe(2);
    expect(getNextActiveIndex(2, 1, enabled)).toBe(1);
    expect(getNextActiveIndex(1, -1, enabled)).toBe(2);
    expect(getNextActiveIndex(-1, 1, [false])).toBe(-1);
  });
});
