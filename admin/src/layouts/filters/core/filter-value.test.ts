import { describe, expect, it } from "vitest";
import { FilterOperator } from "./types";
import type { IFilterValue } from "./types";
import { hasFilterLink, removeFilterValue, toggleFilterLink } from "./filter-value";

const filter = (id: string, link?: "or", fixed = false): IFilterValue & { fixed?: boolean } => ({
  id,
  keyPath: [fixed ? "fixed" : "title"],
  operator: FilterOperator.ILike,
  value: [id],
  ...(link ? { link } : {}),
});
const isFixed = (value: IFilterValue) => value.keyPath[0] === "fixed";
const describeLinks = (values: IFilterValue[]) =>
  values
    .map((value, index) =>
      hasFilterLink(values, index, isFixed) ? `${value.link ?? "and"} ${value.id}` : value.id,
    )
    .join(" ");

describe("filter links", () => {
  it("SC-1lx7: toggles the link between AND and OR", () => {
    const values = [filter("a"), filter("b")];
    const toggled = toggleFilterLink(values, "b");
    expect(describeLinks(toggled)).toBe("a or b");
    expect(describeLinks(toggleFilterLink(toggled, "b"))).toBe("a and b");
  });

  it("SC-u3qv: removing a filter removes the adjacent link", () => {
    const values = [filter("a"), filter("b"), filter("c", "or")];
    expect(describeLinks(removeFilterValue(values, "b"))).toBe("a or c");
    expect(describeLinks(removeFilterValue(values, "a"))).toBe("b or c");
    const orFirst = [filter("a"), filter("b", "or"), filter("c")];
    expect(describeLinks(removeFilterValue(orFirst, "a"))).toBe("b and c");
    expect(removeFilterValue(orFirst, "a")[0]).not.toHaveProperty("link");
  });

  it("does not link fixed filters", () => {
    const values = [filter("x", undefined, true), filter("a"), filter("b", "or")];
    expect(describeLinks(values)).toBe("x a or b");
    expect(describeLinks(removeFilterValue(values, "a", isFixed))).toBe("x b");
  });
});
