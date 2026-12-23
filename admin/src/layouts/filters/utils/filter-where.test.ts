import { describe, expect, it } from "vitest";
import { FilterOperator, FilterType } from "../core/types";
import type { FilterScalar, IFilterSchema, IResolvedFilter } from "../core/types";
import { buildFilterWhere, createFilterNode, createStartsWithTransformer } from "./filter-where";

const resolved = (
  type: FilterType,
  operator: FilterOperator,
  value: FilterScalar[],
  payloadKey: string,
  extra: Partial<IFilterSchema> & Pick<IResolvedFilter, "link"> = {},
): IResolvedFilter => {
  const { link, ...schema } = extra;
  return {
    id: payloadKey,
    keyPath: [payloadKey],
    operator,
    value,
    ...(link ? { link } : {}),
    schema: {
      key: payloadKey,
      type,
      operators: [operator],
      payloadKey,
      ...schema,
    },
    parents: [],
  };
};

describe("buildFilterWhere", () => {
  it("SC-nx6t: builds the text operators shown in the filter menu", () => {
    const cases: [FilterOperator, object][] = [
      [FilterOperator.Eq, { title: { _eq: "red" } }],
      [FilterOperator.NotEq, { _not: { title: { _eq: "red" } } }],
      [FilterOperator.ILike, { title: { _containsi: "red" } }],
      [FilterOperator.NotILike, { _not: { title: { _containsi: "red" } } }],
      [FilterOperator.StartsWith, { title: { _startsWithi: "red" } }],
      [FilterOperator.NotStartsWith, { _not: { title: { _startsWithi: "red" } } }],
      [FilterOperator.EndsWith, { title: { _endsWithi: "red" } }],
      [FilterOperator.NotEndsWith, { _not: { title: { _endsWithi: "red" } } }],
    ];
    for (const [operator, expected] of cases) {
      expect(
        buildFilterWhere([resolved(FilterType.String, operator, [" red "], "title")]).where,
      ).toEqual(expected);
    }
  });

  it("builds negative operators as _not over the positive condition", () => {
    expect(
      buildFilterWhere([resolved(FilterType.String, FilterOperator.NotILike, [" red "], "title")])
        .where,
    ).toEqual({ _not: { title: { _containsi: "red" } } });
    expect(
      buildFilterWhere([resolved(FilterType.Enum, FilterOperator.NotIn, ["A"], "status")]).where,
    ).toEqual({ _not: { status: { _in: ["A"] } } });
  });

  it("compares booleans with _eq instead of the null-check _is", () => {
    expect(
      buildFilterWhere([resolved(FilterType.Boolean, FilterOperator.Is, [true], "enabled")]).where,
    ).toEqual({ enabled: { _eq: true } });
    expect(
      buildFilterWhere([resolved(FilterType.Boolean, FilterOperator.IsNot, [true], "enabled")])
        .where,
    ).toEqual({ _not: { enabled: { _eq: true } } });
  });

  it("SC-2zbi: compiles list relation existence and membership operators", () => {
    const tags = (operator: FilterOperator, value: FilterScalar[]) =>
      resolved(FilterType.Relation, operator, value, "tags._some.id", {
        relation: { kind: "many", mode: "membership" },
      });
    expect(buildFilterWhere([tags(FilterOperator.Exists, [])]).where).toEqual({
      tags: { _some: {} },
    });
    expect(buildFilterWhere([tags(FilterOperator.NotExists, [])]).where).toEqual({
      tags: { _none: {} },
    });
    expect(buildFilterWhere([tags(FilterOperator.NotIn, ["a"])]).where).toEqual({
      tags: { _none: { id: { _in: ["a"] } } },
    });
  });

  it("SC-nc7b: adds search and fixed filters as separate top-level _and items", () => {
    const filters = [
      resolved(FilterType.String, FilterOperator.ILike, ["a"], "title"),
      resolved(FilterType.String, FilterOperator.ILike, ["b"], "handle", { link: "or" }),
      resolved(FilterType.Enum, FilterOperator.In, ["OPEN"], "status", { fixed: true }),
    ];
    expect(
      buildFilterWhere(filters, { conditions: [{ name: { _containsi: "q" } }] }).where,
    ).toEqual({
      _and: [
        { _or: [{ handle: { _containsi: "b" } }, { title: { _containsi: "a" } }] },
        { status: { _in: ["OPEN"] } },
        { name: { _containsi: "q" } },
      ],
    });
  });

  it("SC-v4r8: combines search and adjacent filters with AND or OR in token order", () => {
    const filters = [
      resolved(FilterType.String, FilterOperator.ILike, ["a"], "title"),
      resolved(FilterType.String, FilterOperator.ILike, ["b"], "handle", { link: "or" }),
    ];
    const searchCondition = { name: { _containsi: "q" } };
    expect(buildFilterWhere(filters, { searchCondition, searchPosition: 0 }).where).toEqual({
      _or: [
        { handle: { _containsi: "b" } },
        { name: { _containsi: "q" }, title: { _containsi: "a" } },
      ],
    });
    expect(
      buildFilterWhere([{ ...filters[0] }, { ...filters[1], link: undefined }], {
        searchCondition,
        searchPosition: 1,
        searchLink: "or",
      }).where,
    ).toEqual({
      _or: [
        { handle: { _containsi: "b" }, name: { _containsi: "q" } },
        { title: { _containsi: "a" } },
      ],
    });
  });

  it("uses node transformers and multi-value prefix search", () => {
    const filter = resolved(FilterType.Enum, FilterOperator.In, ["video", "image"], "mimeType");
    expect(
      buildFilterWhere([filter], { transformers: { mimeType: createStartsWithTransformer() } })
        .where,
    ).toEqual({
      _or: [{ mimeType: { _startsWithi: "image" } }, { mimeType: { _startsWithi: "video" } }],
    });
  });

  describe("without logical operators", () => {
    const enabled = resolved(FilterType.Boolean, FilterOperator.Is, [true], "enabled");
    const transformers = { enabled: (filter: IResolvedFilter) => createFilterNode(filter, true) };

    it("merges filters, links and search into one flat object", () => {
      const status = resolved(FilterType.Enum, FilterOperator.In, ["A"], "statuses", {
        link: "or",
      });
      expect(
        buildFilterWhere([enabled, status], {
          transformers,
          conditions: [{ handle: "shoes" }],
          logicalOperators: false,
        }),
      ).toEqual({
        where: { enabled: true, handle: "shoes", statuses: { _in: ["A"] } },
        error: null,
      });
    });

    it("rejects conditions that need _and, _or or _not", () => {
      const disabled = { ...enabled, id: "disabled", value: [false] };
      const repeated = buildFilterWhere([enabled, disabled], {
        transformers: {
          enabled: (filter: IResolvedFilter) => createFilterNode(filter, filter.value[0]),
        },
        logicalOperators: false,
      });
      expect(repeated.error?.kind).toBe("logical");
      const negated = buildFilterWhere(
        [resolved(FilterType.Enum, FilterOperator.NotIn, ["A"], "statuses")],
        { logicalOperators: false },
      );
      expect(negated.error?.kind).toBe("logical");
    });
  });
});
