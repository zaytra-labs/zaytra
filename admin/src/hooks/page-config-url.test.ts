import { afterEach, describe, expect, it, vi } from "vitest";
import { FilterOperator, FilterType } from "@/layouts/filters/core";
import type { IFilterSchema, IFilterValue } from "@/layouts/filters/core";
import { parsePageConfigUrl, stringifyPageConfigUrl, writeUrlQuery } from "./page-config-url";

afterEach(() => vi.unstubAllGlobals());

const schema: IFilterSchema[] = [
  {
    key: "status",
    type: FilterType.Enum,
    operators: [FilterOperator.In, FilterOperator.Eq],
    payloadKey: "status",
    options: [
      { label: "open", value: "OPEN" },
      { label: "closed", value: "CLOSED" },
    ],
  },
  {
    key: "date_created",
    type: FilterType.Date,
    operators: [FilterOperator.Gte],
    payloadKey: "createdAt",
  },
  {
    key: "member",
    type: FilterType.Relation,
    operators: [FilterOperator.In],
    payloadKey: "members._some.id",
    relation: { kind: "many" },
    entity: "member",
    children: [
      {
        key: "login_count",
        type: FilterType.Integer,
        operators: [FilterOperator.Gte, FilterOperator.Lte],
        payloadKey: "members.loginCount",
      },
    ],
  },
  {
    key: "tag",
    type: FilterType.Relation,
    operators: [FilterOperator.In, FilterOperator.NotIn, FilterOperator.Exists],
    payloadKey: "tags._some.id",
    relation: { kind: "many", mode: "membership" },
    entity: "tag",
  },
];

const options = {
  filterSchema: schema,
  sortColIds: ["createdAt", "number"],
  pageSizeOptions: [10, 50],
};

function filter(partial: Omit<IFilterValue, "id" | "value"> & Partial<IFilterValue>): IFilterValue {
  return { id: partial.keyPath.join("."), value: [], ...partial };
}

describe("page config url", () => {
  it("keeps modal brackets and unrelated query text when writing page config", () => {
    const replaceState = vi.fn();
    vi.stubGlobal("window", {
      location: {
        href: "https://admin.test/media?modals[0][type]=media-upload&modals[0][id]=AEYBoRg9TVh2_5A-zZekoP7Q&sort=old#details",
      },
      history: { state: { key: "next" }, replaceState },
    });

    writeUrlQuery("sort=-title");

    expect(replaceState).toHaveBeenCalledOnce();
    expect(replaceState.mock.calls[0][2].href).toBe(
      "https://admin.test/media?modals[0][type]=media-upload&modals[0][id]=AEYBoRg9TVh2_5A-zZekoP7Q&sort=-title#details",
    );
  });

  it("preserves relative date presets in the URL", () => {
    const query = stringifyPageConfigUrl({
      search: "",
      pageSize: null,
      sort: null,
      filters: [
        filter({
          keyPath: ["date_created"],
          operator: FilterOperator.Gte,
          value: ["relative:7d"],
        }),
      ],
    });
    expect(parsePageConfigUrl(query, options).filters![0].value).toEqual(["relative:7d"]);
  });

  it("round-trips a selectable parent and its nested filter", () => {
    const query = stringifyPageConfigUrl({
      search: "",
      pageSize: null,
      sort: null,
      filters: [
        filter({ keyPath: ["member"], operator: FilterOperator.In, value: ["member-id"] }),
        filter({ keyPath: ["member", "login_count"], operator: FilterOperator.Gte, value: [10] }),
      ],
    });
    expect(
      parsePageConfigUrl(query, options).filters?.map(({ keyPath, value }) => ({ keyPath, value })),
    ).toEqual([
      { keyPath: ["member"], value: ["member-id"] },
      { keyPath: ["member", "login_count"], value: [10] },
    ]);
  });

  it("writes a readable query", () => {
    const query = stringifyPageConfigUrl({
      search: " report ",
      pageSize: 50,
      sort: ["-createdAt", "number"],
      filters: [
        filter({ keyPath: ["status"], operator: FilterOperator.In, value: ["OPEN", "CLOSED"] }),
        filter({
          keyPath: ["member", "login_count"],
          operator: FilterOperator.Gte,
          value: [10],
          link: "or",
        }),
        filter({ keyPath: ["status"], operator: FilterOperator.Eq, value: [] }),
      ],
    });

    expect(query).toBe(
      "q=report&size=50&sort=-createdAt&sort=number" +
        "&filter[0][key]=status&filter[0][op]=in&filter[0][v]=OPEN&filter[0][v]=CLOSED" +
        "&filter[1][key]=member.login_count&filter[1][op]=gte&filter[1][v]=10&filter[1][link]=or",
    );
  });

  it("round-trips state, reviving value types", () => {
    const query = stringifyPageConfigUrl({
      search: "a b",
      pageSize: 10,
      sort: ["number"],
      filters: [
        filter({ keyPath: ["status"], operator: FilterOperator.In, value: ["OPEN"] }),
        filter({
          keyPath: ["date_created"],
          operator: FilterOperator.Gte,
          value: ["2026-01-01"],
        }),
        filter({
          keyPath: ["member", "login_count"],
          operator: FilterOperator.Lte,
          value: [5],
        }),
      ],
    });

    const state = parsePageConfigUrl(query, options);

    expect(state.search).toBe("a b");
    expect(state.pageSize).toBe(10);
    expect(state.sort).toEqual([{ colId: "number", sort: "asc" }]);
    expect(state.filters).toHaveLength(3);
    expect(state.filters![0]).toMatchObject({ keyPath: ["status"], value: ["OPEN"] });
    expect(state.filters![1]).toMatchObject({ keyPath: ["date_created"], value: ["2026-01-01"] });
    expect(state.filters![2]).toMatchObject({ keyPath: ["member", "login_count"], value: [5] });
    expect(new Set(state.filters!.map((item) => item.id)).size).toBe(3);
  });

  it("SC-v4r8: preserves the search link and position", () => {
    const query = stringifyPageConfigUrl({
      search: "report",
      searchLink: "or",
      searchPosition: 1,
      pageSize: null,
      sort: null,
      filters: [
        filter({ keyPath: ["status"], operator: FilterOperator.In, value: ["OPEN"] }),
        filter({ keyPath: ["status"], operator: FilterOperator.In, value: ["CLOSED"] }),
      ],
    });
    expect(parsePageConfigUrl(query, options)).toMatchObject({
      search: "report",
      searchLink: "or",
      searchPosition: 1,
    });
  });

  it("parses a url-encoded query as produced by the browser", () => {
    const state = parsePageConfigUrl(
      "?filter%5B0%5D%5Bkey%5D=status&filter%5B0%5D%5Bop%5D=in" +
        "&filter%5B0%5D%5Bv%5D=OPEN&filter%5B0%5D%5Bv%5D=CLOSED&sort=-createdAt",
      options,
    );
    expect(state.filters![0].value).toEqual(["OPEN", "CLOSED"]);
    expect(state.sort).toEqual([{ colId: "createdAt", sort: "desc" }]);
  });

  it("survives URLSearchParams re-encoding (as returned by next/navigation)", () => {
    const query = stringifyPageConfigUrl({
      search: "a, b&c",
      pageSize: null,
      sort: ["-createdAt", "number"],
      filters: [
        filter({ keyPath: ["status"], operator: FilterOperator.In, value: ["OPEN", "CLOSED"] }),
      ],
    });
    const reencoded = new URLSearchParams(query).toString();
    const state = parsePageConfigUrl(reencoded, options);
    expect(state.search).toBe("a, b&c");
    expect(state.sort).toHaveLength(2);
    expect(state.filters![0].value).toEqual(["OPEN", "CLOSED"]);
  });

  it("ignores unknown or invalid params", () => {
    const state = parsePageConfigUrl(
      "size=7&sort=-nope&filter[0][key]=missing&filter[0][op]=in&filter[0][v]=1" +
        "&filter[1][key]=status&filter[1][op]=between&filter[1][v]=OPEN" +
        "&filter[2][key]=status&filter[2][op]=in&filter[2][v]=NOPE" +
        "&filter[3][key]=date_created&filter[3][op]=gte&filter[3][v]=not-a-date" +
        "&filter[4][key]=member.login_count&filter[4][op]=gte&filter[4][v]=abc" +
        "&filter[status][in]=OPEN",
      options,
    );
    expect(state).toEqual({
      search: "",
      searchLink: "and",
      searchPosition: null,
      pageSize: null,
      sort: null,
      filters: null,
    });
  });

  it("SC-b5zw: keeps order, repeated filters and OR links", () => {
    const filters = [
      filter({ id: "a", keyPath: ["tag"], operator: FilterOperator.In, value: ["featured"] }),
      filter({ id: "b", keyPath: ["tag"], operator: FilterOperator.In, value: ["new"] }),
      filter({
        id: "c",
        keyPath: ["status"],
        operator: FilterOperator.In,
        value: ["OPEN"],
        link: "or",
      }),
      filter({ id: "d", keyPath: ["tag"], operator: FilterOperator.Exists, value: [] }),
    ];
    const query = stringifyPageConfigUrl({ search: "", pageSize: null, sort: null, filters });
    const restored = parsePageConfigUrl(new URLSearchParams(query).toString(), options).filters!;
    expect(restored.map(({ id: _id, ...rest }) => rest)).toEqual(
      filters.map(({ id: _id, ...rest }) => rest),
    );
  });

  it("restores more filters than the qs array limit in order", () => {
    const filters = Array.from({ length: 25 }, (_, index) =>
      filter({
        id: String(index),
        keyPath: ["tag"],
        operator: FilterOperator.In,
        value: [`t${index}`],
      }),
    );
    const query = stringifyPageConfigUrl({ search: "", pageSize: null, sort: null, filters });
    expect(parsePageConfigUrl(query, options).filters!.map((item) => item.value[0])).toEqual(
      filters.map((item) => item.value[0]),
    );
  });
});
