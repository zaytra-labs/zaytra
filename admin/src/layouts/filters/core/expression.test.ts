import { describe, expect, it } from "vitest";
import {
  FilterExpressionError,
  MAX_AND_GROUPS,
  buildFilterExpr,
  compileFilterExpr,
  parseFilterPath,
} from "./expression";
import type { FilterExpr, FilterNode } from "./expression";

const token = (node: FilterNode): FilterExpr => ({ kind: "token", node });
const and = (...items: FilterExpr[]): FilterExpr => ({ kind: "and", items });
const or = (...items: FilterExpr[]): FilterExpr => ({ kind: "or", items });

const quota = (op: string, value: number) =>
  token({ scope: ["members"], path: ["quota", "max"], condition: { [op]: value } });
const timezone = (value: string) =>
  token({ scope: ["members"], path: ["timezone"], condition: { _eq: value } });
const organization = (...ids: string[]) =>
  token({ scope: ["members", "roles"], path: ["organization", "id"], condition: { _in: ids } });
const seats = token({
  scope: ["members", "roles"],
  path: ["seats"],
  condition: { _gt: 0 },
});
const team = (id: string) => token({ scope: [], path: ["teamId"], condition: { _in: [id] } });
const tag = (id: string, negated = false) =>
  token({
    scope: ["tags"],
    path: ["id"],
    condition: { _in: [id] },
    ...(negated ? { negated: "tags" } : { membership: true }),
  });

describe("parseFilterPath", () => {
  it("splits list relations from the field path", () => {
    expect(parseFilterPath("members._some.roles._some.organization.id")).toEqual({
      scope: ["members", "roles"],
      path: ["organization", "id"],
    });
    expect(parseFilterPath("owner.name")).toEqual({
      scope: [],
      path: ["owner", "name"],
    });
  });

  it.each(["members._every.title", "members._none.title", "_some.title", "a.b._some.c"])(
    "rejects %s",
    (path) => {
      expect(() => parseFilterPath(path)).toThrow();
    },
  );
});

describe("buildFilterExpr", () => {
  const node = (name: string): FilterNode => ({
    scope: [],
    path: [name],
    condition: { _eq: name },
  });

  it("binds AND tighter than OR", () => {
    expect(
      buildFilterExpr([
        { node: node("a") },
        { node: node("b"), link: "and" },
        { node: node("c"), link: "or" },
      ]),
    ).toEqual(or(and(token(node("a")), token(node("b"))), token(node("c"))));
  });

  it("ignores the link of the first entry", () => {
    expect(buildFilterExpr([{ node: node("a"), link: "or" }])).toEqual(token(node("a")));
    expect(buildFilterExpr([])).toBeUndefined();
  });
});

describe("compileFilterExpr", () => {
  it("keeps conditions on one member and one role together", () => {
    expect(compileFilterExpr(and(quota("_gte", 10000), organization("kyiv"), seats))).toEqual({
      members: {
        _some: {
          quota: { max: { _gte: 10000 } },
          roles: { _some: { seats: { _gt: 0 }, organization: { id: { _in: ["kyiv"] } } } },
        },
      },
    });
  });

  it("SC-dt3r: keeps OR over one relation inside _some", () => {
    expect(
      compileFilterExpr(
        or(and(quota("_gt", 10000), timezone("red")), and(quota("_gt", 10000), timezone("blue"))),
      ),
    ).toEqual({
      members: {
        _some: {
          _or: [
            { timezone: { _eq: "blue" }, quota: { max: { _gt: 10000 } } },
            { timezone: { _eq: "red" }, quota: { max: { _gt: 10000 } } },
          ],
        },
      },
    });
  });

  it("SC-k36c: expands a mixed OR so that each branch has its own member", () => {
    expect(
      compileFilterExpr(
        or(and(quota("_gt", 10000), timezone("red")), and(team("alpha"), timezone("red"))),
      ),
    ).toEqual({
      _or: [
        { members: { _some: { timezone: { _eq: "red" }, quota: { max: { _gt: 10000 } } } } },
        { members: { _some: { timezone: { _eq: "red" } } }, teamId: { _in: ["alpha"] } },
      ],
    });
  });

  it("expands ∃v((P ∨ N) ∧ R) without requiring a member for the team branch", () => {
    expect(compileFilterExpr(and(or(quota("_gt", 1), team("alpha")), timezone("red")))).toEqual({
      _or: [
        { members: { _some: { timezone: { _eq: "red" }, quota: { max: { _gt: 1 } } } } },
        { members: { _some: { timezone: { _eq: "red" } } }, teamId: { _in: ["alpha"] } },
      ],
    });
  });

  it("does not require the relation in a branch without its conditions", () => {
    expect(compileFilterExpr(or(quota("_gt", 1), team("alpha")))).toEqual({
      _or: [{ members: { _some: { quota: { max: { _gt: 1 } } } } }, { teamId: { _in: ["alpha"] } }],
    });
  });

  it("SC-kvl3: contradictory conditions stay on one member", () => {
    expect(
      compileFilterExpr(
        and(quota("_gt", 10000), timezone("red"), quota("_lt", 5000), timezone("blue")),
      ),
    ).toEqual({
      members: {
        _some: {
          _and: [{ timezone: { _eq: "blue" } }, { timezone: { _eq: "red" } }],
          quota: { max: { _gt: 10000, _lt: 5000 } },
        },
      },
    });
  });

  it("SC-xii5: nested negation belongs to the same outer member", () => {
    const notKyiv = token({
      scope: ["members", "roles"],
      negated: "roles",
      path: ["organization", "id"],
      condition: { _in: ["kyiv"] },
    });
    expect(compileFilterExpr(and(quota("_gt", 10000), notKyiv))).toEqual({
      members: {
        _some: {
          quota: { max: { _gt: 10000 } },
          roles: { _none: { organization: { id: { _in: ["kyiv"] } } } },
        },
      },
    });
  });

  it("SC-pqmb: a single nested negation means a member without roles", () => {
    const noRoles = token({ scope: ["members", "roles"], negated: "roles", path: [] });
    expect(compileFilterExpr(noRoles)).toEqual({ members: { _some: { roles: { _none: {} } } } });
  });

  it("SC-ps5u / SC-a0xh: membership and negated filters are checked independently", () => {
    expect(compileFilterExpr(and(tag("sale"), tag("new"), tag("archive", true)))).toEqual({
      _and: [
        { tags: { _none: { id: { _in: ["archive"] } } } },
        { tags: { _some: { id: { _in: ["new"] } } } },
        { tags: { _some: { id: { _in: ["sale"] } } } },
      ],
    });
    expect(compileFilterExpr(and(tag("archive", true), tag("draft", true)))).toEqual({
      _and: [
        { tags: { _none: { id: { _in: ["archive"] } } } },
        { tags: { _none: { id: { _in: ["draft"] } } } },
      ],
    });
  });

  it("SC-a9wu: membership inside an element relates to the same member", () => {
    const option = (id: string) =>
      token({
        scope: ["members", "options"],
        membership: true,
        path: ["id"],
        condition: { _in: [id] },
      });
    expect(compileFilterExpr(and(option("red"), option("m")))).toEqual({
      members: {
        _some: {
          _and: [
            { options: { _some: { id: { _in: ["m"] } } } },
            { options: { _some: { id: { _in: ["red"] } } } },
          ],
        },
      },
    });
  });

  it("compiles «not one of» a single relation as _not over the positive predicate", () => {
    expect(
      compileFilterExpr(
        token({ scope: [], path: ["owner", "id"], condition: { _in: ["c"] }, not: true }),
      ),
    ).toEqual({ _not: { owner: { id: { _in: ["c"] } } } });
  });

  it("compiles existence checks of list relations", () => {
    expect(compileFilterExpr(token({ scope: ["tags"], path: [], membership: true }))).toEqual({
      tags: { _some: {} },
    });
    expect(compileFilterExpr(token({ scope: ["tags"], negated: "tags", path: [] }))).toEqual({
      tags: { _none: {} },
    });
    expect(compileFilterExpr(token({ scope: ["members"], path: [] }))).toEqual({
      members: { _some: {} },
    });
  });

  it("SC-1kju: scalar negation in a list is a condition on the element", () => {
    expect(
      compileFilterExpr(
        token({
          scope: ["members"],
          path: ["title"],
          condition: { _containsi: "red" },
          not: true,
        }),
      ),
    ).toEqual({ members: { _some: { _not: { title: { _containsi: "red" } } } } });
  });

  it("SC-18i2: a multi-value token stays inside its element", () => {
    expect(compileFilterExpr(and(quota("_gt", 1), organization("kyiv", "lviv")))).toEqual({
      members: {
        _some: {
          quota: { max: { _gt: 1 } },
          roles: { _some: { organization: { id: { _in: ["kyiv", "lviv"] } } } },
        },
      },
    });
    const prefix = token({
      scope: [],
      path: ["mimeType"],
      condition: { _or: [{ _startsWithi: "video" }, { _startsWithi: "image" }] },
    });
    expect(compileFilterExpr(and(prefix, team("alpha")))).toEqual({
      _or: [{ mimeType: { _startsWithi: "image" } }, { mimeType: { _startsWithi: "video" } }],
      teamId: { _in: ["alpha"] },
    });
  });

  it("SC-1ome: repeated conditions on one field are not overwritten", () => {
    const title = (text: string) =>
      token({ scope: [], path: ["name"], condition: { _containsi: text } });
    expect(compileFilterExpr(and(title("alpha"), title("sneakers")))).toEqual({
      _and: [{ name: { _containsi: "alpha" } }, { name: { _containsi: "sneakers" } }],
    });
  });

  it("SC-xbxa: permutations of AND/OR operands produce identical where", () => {
    const a = compileFilterExpr(
      or(and(team("alpha"), quota("_gt", 1)), and(tag("sale"), timezone("red"))),
    );
    const b = compileFilterExpr(
      or(and(timezone("red"), tag("sale")), and(quota("_gt", 1), team("alpha"))),
    );
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });

  it("SC-yyfx: rejects more AND groups than the limit", () => {
    const branches = (prefix: string) =>
      or(
        ...Array.from({ length: 5 }, (_, index) =>
          token({ scope: [], path: [`${prefix}${index}`], condition: { _eq: index } }),
        ),
      );
    expect(() => compileFilterExpr(and(branches("a"), branches("b")))).toThrow(
      FilterExpressionError,
    );
    const atLimit = or(
      ...Array.from({ length: MAX_AND_GROUPS }, (_, index) =>
        token({ scope: [], path: [`f${index}`], condition: { _eq: index } }),
      ),
    );
    expect(() => compileFilterExpr(atLimit)).not.toThrow();
  });

  it("rejects inconsistent nodes", () => {
    expect(() =>
      compileFilterExpr(token({ scope: ["members"], negated: "tags", path: [] })),
    ).toThrow();
    expect(() =>
      compileFilterExpr(
        token({
          scope: [],
          path: ["a"],
          condition: { _eq: 1 },
          not: true,
          negated: "a",
        } as FilterNode),
      ),
    ).toThrow();
  });
});
