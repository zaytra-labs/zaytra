// @vitest-environment jsdom
import { act, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FilterOperator, FilterType } from "@/layouts/filters/core/types";
import { usePageConfig, type UsePageConfigReturn } from "./use-page-config";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("./use-grid-state", () => ({
  useGridState: () => ({ initialState: undefined, onStateUpdated: () => {} }),
}));
vi.mock("./use-grid-sort", () => ({
  useGridSort: () => ({ onSortChanged: () => {} }),
}));

const filterSchema = [
  {
    key: "title",
    type: FilterType.String,
    operators: [FilterOperator.ILike],
    payloadKey: "title",
  },
];
const sortFieldMapping = { title: "Title" };

let config: UsePageConfigReturn<object, string>;
let container: HTMLDivElement;
let root: Root;

function Harness() {
  const gridRef = useRef(null);
  config = usePageConfig({
    gridRef,
    storageKey: "pagination-test",
    filterSchema,
    sortFieldMapping,
    defaultSort: [{ colId: "title", sort: "asc" }],
    searchField: "title",
    urlSync: false,
  });
  return null;
}

beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement("div");
  root = createRoot(container);
  act(() => root.render(<Harness />));
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

describe("usePageConfig list requests", () => {
  it("starts AG Grid with the sort used by the first query", () => {
    expect(config.gridStateProps.initialState?.sort?.sortModel).toEqual([
      { colId: "title", sort: "asc" },
    ]);
    expect(config.orderBy).toEqual([{ field: "Title", direction: "asc" }]);
  });

  it("debounces search and filter edits into one applied condition", () => {
    act(() => config.setSearchValue("red"));
    act(() => vi.advanceTimersByTime(200));
    act(() => config.setSearchValue("red shoes"));
    act(() =>
      config.setFilters([
        { id: "title", keyPath: ["title"], operator: FilterOperator.ILike, value: ["boots"] },
      ]),
    );

    expect(config.where).toBeUndefined();
    act(() => vi.advanceTimersByTime(299));
    expect(config.where).toBeUndefined();
    act(() => vi.advanceTimersByTime(1));
    expect(JSON.stringify(config.where)).toContain("red shoes");
    expect(JSON.stringify(config.where)).toContain("boots");
  });

  it("requests the first page immediately when applied filters change", () => {
    act(() => config.goToNextPage("end-cursor"));
    expect(config.after).toBe("end-cursor");

    act(() => config.setSearchValue("new"));
    expect(config.after).toBe("end-cursor");
    act(() => vi.advanceTimersByTime(300));

    expect(config.after).toBeNull();
    expect(config.currentPage).toBe(0);
    expect(JSON.stringify(config.where)).toContain("new");
  });
});
