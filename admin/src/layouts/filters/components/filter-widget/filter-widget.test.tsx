// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { IntlProvider } from "react-intl";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FilterOperator, FilterType } from "../../core/types";
import type { IFilterSchema, IFilterValue } from "../../core/types";
import { FilterWidget } from "./filter-widget";
import { FilterValueTrigger } from "./filter-value-tags";

const schema: IFilterSchema[] = [
  {
    key: "title",
    type: FilterType.String,
    operators: [FilterOperator.ILike],
    payloadKey: "title",
  },
  {
    key: "status",
    type: FilterType.Enum,
    operators: [FilterOperator.In],
    payloadKey: "status",
    fixed: true,
    options: [{ label: "Open", value: "OPEN" }],
  },
];

interface HarnessState {
  value: IFilterValue[];
  search: string;
}

let state: HarnessState;

function Harness({
  initial,
  withSearch = true,
  logicalOperators,
  error,
}: {
  initial: HarnessState;
  withSearch?: boolean;
  logicalOperators?: boolean;
  error?: string;
}) {
  const [value, setValue] = useState(initial.value);
  const [search, setSearch] = useState(initial.search);
  state = { value, search };
  return (
    <FilterWidget
      options={schema}
      value={value}
      onChange={setValue}
      searchProps={withSearch ? { searchValue: search, onChangeSearchValue: setSearch } : undefined}
      logicalOperators={logicalOperators}
      error={error}
    />
  );
}

let container: HTMLDivElement;
let root: Root;

function render(node: React.ReactNode, locale = "en") {
  act(() => {
    root.render(
      <IntlProvider
        locale={locale}
        messages={{
          "admin.core.filters.filterWidget.defaultFieldDescription":
            "Shows only records whose {field} value meets the selected condition.",
          "admin.core.filters.types.string": "String",
          "admin.core.filters.types.enum": "List",
          "admin.core.filters.types.number": "Number",
        }}
        onError={() => {}}
      >
        {node}
      </IntlProvider>,
    );
  });
}

const searchInputs = () =>
  Array.from(document.querySelectorAll<HTMLInputElement>('[data-testid="search-input"]'));
const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);

function type(input: HTMLInputElement, text: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function press(target: Element, key: string) {
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
}

/** Test ids of filter bar elements in order; the search field is wrapped in a field stop. */
const rowOrder = () =>
  Array.from(byTestId("search-input")!.closest("div")!.children).map(
    (node) =>
      node.getAttribute("data-testid") ??
      node.querySelector("[data-testid]")?.getAttribute("data-testid") ??
      null,
  );

function focus(element: HTMLElement) {
  act(() => element.focus());
}

function click(element: HTMLElement) {
  act(() => {
    element.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    element.click();
  });
}

const titleFilter: IFilterValue = {
  id: "t1",
  keyPath: ["title"],
  operator: FilterOperator.ILike,
  value: [],
};

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

describe("FilterWidget", () => {
  it("opens the picker on focus and adds the active filter with the keyboard", () => {
    render(<Harness initial={{ value: [], search: "" }} />);
    const input = searchInputs()[0];
    focus(input);

    expect(input.getAttribute("aria-expanded")).toBe("true");
    expect(byTestId("filter-option-status")).not.toBeNull();

    // Items are sorted by name: Status, Title.
    press(input, "ArrowDown");
    press(input, "ArrowDown");
    expect(input.getAttribute("aria-activedescendant")).toBeTruthy();
    press(input, "Enter");

    expect(state.value).toHaveLength(1);
    expect(state.value[0]).toMatchObject({ keyPath: ["title"], value: [] });
    expect(byTestId("filter-badge-title")).not.toBeNull();
  });

  it("applies raw search from the autocomplete and keeps it before later filters", () => {
    render(<Harness initial={{ value: [], search: "" }} />);
    const input = searchInputs()[0];
    focus(input);
    type(input, "shoes");

    expect(byTestId("filter-autocomplete")).not.toBeNull();
    press(input, "Enter");
    expect(state.search).toBe("shoes");
    expect((byTestId("filter-raw-search-input") as HTMLInputElement).value).toBe('"shoes"');

    type(input, "tit");
    click(byTestId("filter-autocomplete-option-title")!);
    const order = rowOrder();
    expect(order.indexOf("filter-raw-search-input")).toBeLessThan(
      order.indexOf("filter-badge-title"),
    );
  });

  it("lists nested filters flat with path labels and adds them in one step", () => {
    const nested: IFilterSchema[] = [
      {
        key: "workspace",
        type: FilterType.Relation,
        operators: [],
        payloadKey: "workspaces",
        children: [
          {
            key: "title",
            type: FilterType.String,
            operators: [FilterOperator.ILike],
            payloadKey: "workspaces._some.title",
          },
        ],
      },
      ...schema,
    ];
    let value: IFilterValue[] = [];
    function NestedHarness() {
      const [current, setCurrent] = useState<IFilterValue[]>([]);
      value = current;
      return <FilterWidget options={nested} value={current} onChange={setCurrent} />;
    }
    render(<NestedHarness />);
    const input = searchInputs()[0];
    focus(input);

    // Sections are not shown; leaf filters come as one list by their path label.
    const options = Array.from(document.querySelectorAll('[role="option"]'));
    expect(options.map((option) => option.textContent)).toEqual([
      "statuslist",
      "titlestring",
      "workspace.titlestring",
    ]);
    expect(byTestId("filter-option-workspace")).toBeNull();

    click(byTestId("filter-option-workspaces._some.title")!);
    expect(value).toHaveLength(1);
    expect(value[0].keyPath).toEqual(["workspace", "title"]);
    const token = byTestId("filter-badge-workspaces._some.title")!;
    expect(token.getAttribute("aria-label")).toBe("workspace.title");
    expect(token.querySelector<HTMLInputElement>('[data-testid="filter-key-input"]')!.value).toBe(
      "workspace.title",
    );
  });

  describe("filter key", () => {
    const replaceSchema: IFilterSchema[] = [
      schema[0],
      {
        key: "count",
        type: FilterType.Number,
        operators: [FilterOperator.Gt, FilterOperator.Lt],
        payloadKey: "count",
      },
      { ...schema[1], fixed: false },
    ];
    const countFilter: IFilterValue = {
      id: "c1",
      keyPath: ["count"],
      operator: FilterOperator.Lt,
      value: [5],
    };
    function ReplaceHarness({ initial }: { initial: IFilterValue[] }) {
      const [value, setValue] = useState(initial);
      state = { value, search: "" };
      return <FilterWidget options={replaceSchema} value={value} onChange={setValue} />;
    }
    const keyInput = (testId: string) =>
      byTestId(`filter-badge-${testId}`)!.querySelector<HTMLInputElement>(
        '[data-testid="filter-key-input"]',
      )!;

    it("filters the autocomplete by the current key as soon as it opens", () => {
      render(<ReplaceHarness initial={[titleFilter]} />);
      const input = keyInput("title");
      focus(input);

      expect(input.getAttribute("aria-expanded")).toBe("true");
      expect(byTestId("filter-autocomplete-option-title")!.getAttribute("aria-selected")).toBe(
        "true",
      );
      expect(byTestId("filter-autocomplete-option-count")).toBeNull();
      expect(byTestId("filter-autocomplete-option-status")).toBeNull();

      type(input, "sta");
      expect(byTestId("filter-autocomplete-option-status")).not.toBeNull();
      expect(byTestId("filter-autocomplete-option-count")).toBeNull();
      expect(byTestId("filter-raw-search")).toBeNull();

      type(input, "");
      expect(byTestId("filter-autocomplete-option-count")).not.toBeNull();
      expect(byTestId("filter-autocomplete-option-title")).not.toBeNull();
      expect(byTestId("filter-autocomplete-option-status")).not.toBeNull();
    });

    it("focuses on click without placing the caret at the clicked character", () => {
      render(<ReplaceHarness initial={[titleFilter]} />);
      const input = keyInput("title");

      const mouseDown = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
      act(() => input.dispatchEvent(mouseDown));
      expect(mouseDown.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(input);
      expect(input.getAttribute("aria-expanded")).toBe("true");
      expect(input.selectionStart).toBe(input.value.length);

      type(input, "status");
      input.setSelectionRange(2, 2);
      click(input);
      expect(input.selectionStart).toBe(input.value.length);
      expect(input.selectionEnd).toBe(input.value.length);
    });

    it("replaces the filter in place and resets operator and value", () => {
      render(<ReplaceHarness initial={[titleFilter, { ...countFilter, link: "or" }]} />);
      const input = keyInput("count");
      focus(input);
      type(input, "tit");
      press(input, "Enter");

      expect(state.value).toHaveLength(2);
      expect(state.value[0]).toEqual(titleFilter);
      expect(state.value[1]).toMatchObject({
        keyPath: ["title"],
        operator: FilterOperator.ILike,
        value: [],
        link: "or",
      });
      expect(state.value[1].id).not.toBe("c1");
    });

    it("keeps the filter when the same filter is selected", () => {
      render(<ReplaceHarness initial={[countFilter]} />);
      const input = keyInput("count");
      focus(input);
      click(byTestId("filter-autocomplete-option-count")!);

      expect(state.value).toEqual([countFilter]);
      expect(input.getAttribute("aria-expanded")).toBe("false");
      expect(input.value).toBe("count");
    });

    it("restores the label on blur without a selection", () => {
      render(<ReplaceHarness initial={[countFilter]} />);
      const input = keyInput("count");
      focus(input);
      type(input, "tit");
      act(() => input.blur());

      expect(input.value).toBe("count");
      expect(state.value).toEqual([countFilter]);
    });
  });

  it("shows the full path of the active option in the description", () => {
    const nested: IFilterSchema[] = [
      {
        key: "member",
        type: FilterType.Relation,
        operators: [],
        payloadKey: "members",
        children: [
          {
            key: "quota",
            description: "Any member quota",
            type: FilterType.Number,
            operators: [FilterOperator.Gt],
            payloadKey: "members._some.quota.max",
          },
        ],
      },
    ];
    render(<FilterWidget options={nested} value={[]} onChange={() => {}} />);
    focus(searchInputs()[0]);
    const description = byTestId("filter-option-description")!;
    expect(description.textContent).toContain("member.quota");
    expect(description.textContent).toContain("Any member quota");
  });

  it("explains the effect when a filter has no custom description", () => {
    render(<FilterWidget options={schema} value={[]} onChange={() => {}} />);
    focus(searchInputs()[0]);
    const description = byTestId("filter-option-description")!;
    expect(description.textContent).toContain("Shows only records");
    expect(description.textContent).toContain("whose status value");
    expect(description.querySelector('[data-filter-type="Enum"]')?.textContent).toBe("list");
    expect(description.textContent).not.toContain("Type (");
    expect(
      byTestId("filter-option-title")?.querySelector('[data-filter-type="String"]')?.textContent,
    ).toBe("string");
  });

  it("shows integer filters as number without changing their schema type", () => {
    const integerSchema: IFilterSchema = {
      key: "quantity",
      type: FilterType.Integer,
      operators: [FilterOperator.Eq],
      payloadKey: "quantity",
    };
    render(<FilterWidget options={[integerSchema]} value={[]} onChange={() => {}} />);
    focus(searchInputs()[0]);

    const option = byTestId("filter-option-quantity")!;
    expect(option.querySelector('[data-filter-type="Number"]')?.textContent).toBe("number");
    expect(
      byTestId("filter-option-description")?.querySelector('[data-filter-type="Number"]')
        ?.textContent,
    ).toBe("number");
    expect(integerSchema.type).toBe(FilterType.Integer);
  });

  it("focuses editable text and numeric values at the end without mouse caret placement", () => {
    const quantity: IFilterSchema = {
      key: "quantity",
      type: FilterType.Integer,
      operators: [FilterOperator.Eq],
      payloadKey: "quantity",
    };
    function EditableValues() {
      const [value, setValue] = useState<IFilterValue[]>([
        { ...titleFilter, value: ["boots"] },
        { id: "q1", keyPath: ["quantity"], operator: FilterOperator.Eq, value: [123] },
      ]);
      return <FilterWidget options={[schema[0], quantity]} value={value} onChange={setValue} />;
    }
    render(<EditableValues />);

    for (const key of ["title", "quantity"]) {
      const input = byTestId(`filter-badge-value-${key}`)!.querySelector("input")!;
      const mouseDown = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
      act(() => input.dispatchEvent(mouseDown));
      expect(mouseDown.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(input);
      expect(input.selectionStart).toBe(input.value.length);

      input.setSelectionRange(1, 1);
      click(input);
      expect(input.selectionStart).toBe(input.value.length);
      expect(input.selectionEnd).toBe(input.value.length);
    }
  });

  it("focuses an editable absolute date at the end", () => {
    const date: IFilterSchema = {
      key: "date_created",
      type: FilterType.Date,
      operators: [FilterOperator.Eq],
      payloadKey: "createdAt",
    };
    render(
      <FilterWidget
        options={[date]}
        value={[
          {
            id: "d1",
            keyPath: ["date_created"],
            operator: FilterOperator.Eq,
            value: ["2026-10-07"],
          },
        ]}
        onChange={() => {}}
      />,
    );
    const control = byTestId("filter-absolute-date")!;
    const input = control instanceof HTMLInputElement ? control : control.querySelector("input")!;
    const mouseDown = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    act(() => input.dispatchEvent(mouseDown));

    expect(mouseDown.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(input.value.length);
  });

  it("rejects letters and decimal points in an integer filter input", () => {
    const integerSchema: IFilterSchema = {
      key: "quantity",
      type: FilterType.Integer,
      operators: [FilterOperator.Eq],
      payloadKey: "quantity",
    };
    function IntegerFilter() {
      const [value, setValue] = useState<IFilterValue[]>([
        { id: "quantity", keyPath: ["quantity"], operator: FilterOperator.Eq, value: [] },
      ]);
      return <FilterWidget options={[integerSchema]} value={value} onChange={setValue} />;
    }
    render(<IntegerFilter />);
    const input = byTestId("filter-badge-value-quantity")!.querySelector("input")!;
    focus(input);

    type(input, "12");
    expect(input.value).toBe("12");
    type(input, "12x");
    expect(input.value).toBe("12");
    type(input, "12.5");
    expect(input.value).toBe("12");
  });

  it("adds multiple-select filters without selecting an option", () => {
    render(<Harness initial={{ value: [], search: "" }} />);
    const input = searchInputs()[0];
    focus(input);
    click(byTestId("filter-option-status")!);

    expect(state.value[0]).toMatchObject({ keyPath: ["status"], value: [] });
    expect(byTestId("filter-badge-value-status")!.textContent).not.toContain("Open");
    expect(
      byTestId("filter-badge-value-status")!.querySelector("input")!.getAttribute("placeholder"),
    ).toBe('""');
  });

  it("selects multiple options from a menu with checkboxes and keeps it open", () => {
    render(<Harness initial={{ value: [], search: "" }} />);
    focus(searchInputs()[0]);
    click(byTestId("filter-option-status")!);

    const item = () => document.querySelector<HTMLElement>(".ant-dropdown-menu-item")!;
    expect(item().querySelector(".ant-checkbox")).not.toBeNull();
    click(item());
    expect(state.value[0].value).toEqual(["OPEN"]);
    expect(item().querySelector(".ant-checkbox-checked")).not.toBeNull();
    expect(document.querySelector(".ant-dropdown-hidden")).toBeNull();
    expect(byTestId("filter-badge-value-status")!.textContent).toContain("Open");
  });

  it("replaces raw search and moves it after the current filters", () => {
    render(<Harness initial={{ value: [titleFilter], search: "old" }} />);
    const order = rowOrder;
    expect(order().indexOf("filter-raw-search-input")).toBeGreaterThan(
      order().indexOf("filter-badge-title"),
    );

    const input = searchInputs()[0];
    focus(input);
    type(input, "tit");
    click(byTestId("filter-autocomplete-option-title")!);
    focus(input);
    type(input, "new");
    press(input, "Enter");

    expect(state.search).toBe("new");
    expect(document.querySelectorAll('[data-testid="filter-raw-search-input"]')).toHaveLength(1);
    expect((byTestId("filter-raw-search-input") as HTMLInputElement).value).toBe('"new"');
    expect(order().at(-2)).toBe("filter-raw-search-input");
  });

  it("disables raw search without searchProps", () => {
    render(<Harness initial={{ value: [], search: "" }} withSearch={false} />);
    const input = searchInputs()[0];
    focus(input);
    type(input, "tit");

    expect(byTestId("filter-raw-search")!.getAttribute("aria-disabled")).toBe("true");
    press(input, "Enter");
    expect(state.value[0]).toMatchObject({ keyPath: ["title"] });
  });

  it("removes the last token with Backspace and returns focus to its own input", () => {
    render(
      <>
        <Harness initial={{ value: [], search: "" }} />
        <Harness initial={{ value: [titleFilter], search: "" }} />
      </>,
    );
    const second = searchInputs()[1];
    focus(second);
    press(second, "Backspace");
    const token = document.activeElement as HTMLElement;
    expect(token.getAttribute("data-testid")).toBe("filter-badge-title");

    press(token, "Backspace");
    expect(state.value).toHaveLength(0);
    expect(document.activeElement).toBe(second);
  });

  it("keeps fixed filters removable only by the caller", () => {
    render(
      <Harness
        initial={{
          value: [{ id: "s1", keyPath: ["status"], operator: FilterOperator.In, value: [] }],
          search: "",
        }}
      />,
    );
    expect(byTestId("filter-badge-remove-status")).toBeNull();
    press(byTestId("filter-badge-status")!, "Backspace");
    expect(state.value).toHaveLength(1);
  });

  it("keeps spaces while typing a text value", () => {
    render(<Harness initial={{ value: [titleFilter], search: "" }} />);
    const input = byTestId("filter-badge-value-title")!.querySelector("input")!;
    focus(input);
    type(input, "red ");
    expect(state.value[0].value).toEqual(["red "]);
    expect(input.value).toBe("red ");
    type(input, "red shoes");
    expect(state.value[0].value).toEqual(["red shoes"]);
    expect(input.value).toBe("red shoes");
  });

  it("opens the filter list on focus only until an item is added", () => {
    render(<Harness initial={{ value: [titleFilter], search: "" }} />);
    const input = searchInputs()[0];
    focus(input);
    expect(byTestId("filter-option-status")).toBeNull();
    press(input, "ArrowDown");
    expect(byTestId("filter-option-status")).toBeNull();

    type(input, " ");
    expect(byTestId("filter-autocomplete")).toBeNull();
    type(input, "s");
    expect(byTestId("filter-autocomplete")).not.toBeNull();
  });

  it("moves focus to the filter search field after Enter in a value input", async () => {
    render(<Harness initial={{ value: [titleFilter], search: "" }} />);
    const input = byTestId("filter-badge-value-title")!.querySelector("input")!;
    focus(input);
    type(input, "red ");
    press(input, "Enter");
    await act(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    expect(state.value[0].value).toEqual(["red"]);
    expect(document.activeElement).toBe(searchInputs()[0]);
  });

  it("trims a text value when it is applied", () => {
    render(<Harness initial={{ value: [titleFilter], search: "" }} />);
    const input = byTestId("filter-badge-value-title")!.querySelector("input")!;
    focus(input);
    type(input, "  red shoes  ");
    expect(state.value[0].value).toEqual(["  red shoes  "]);
    focus(searchInputs()[0]);
    expect(state.value[0].value).toEqual(["red shoes"]);
  });

  it("shows an empty string filter as a quoted placeholder and values without quotes", () => {
    render(<Harness initial={{ value: [titleFilter], search: "" }} />);
    const input = byTestId("filter-badge-value-title")!.querySelector("input")!;
    expect(input.value).toBe("");
    expect(input.placeholder).toBe('""');

    focus(input);
    type(input, "red shoes");
    focus(searchInputs()[0]);
    expect(input.value).toBe("red shoes");
    expect(state.value[0].value).toEqual(["red shoes"]);
  });

  it("keeps focus while clearing raw search and removes it on commit", () => {
    render(<Harness initial={{ value: [], search: "a" }} />);
    const searchToken = byTestId("filter-raw-search-input") as HTMLInputElement;
    focus(searchToken);
    type(searchToken, '""');
    expect(document.activeElement).toBe(searchToken);
    expect(searchToken.value).toBe('""');
    expect(state.search).toBe("a");
    type(searchToken, "");
    expect(document.activeElement).toBe(searchToken);
    expect(searchToken.value).toBe("");
    focus(searchInputs()[0]);
    expect(state.search).toBe("");
    expect(byTestId("filter-raw-search-input")).toBeNull();
  });

  it("lets the user delete the raw search quotes", () => {
    render(<Harness initial={{ value: [], search: "a" }} />);
    const searchToken = byTestId("filter-raw-search-input") as HTMLInputElement;
    focus(searchToken);
    type(searchToken, 'a"');
    expect(searchToken.value).toBe('a"');
    type(searchToken, "a");
    expect(searchToken.value).toBe("a");
    expect(document.activeElement).toBe(searchToken);
    focus(searchInputs()[0]);
    expect(state.search).toBe("a");
  });

  it("closes the popup on Escape", () => {
    vi.useFakeTimers();
    render(<Harness initial={{ value: [], search: "" }} />);
    const input = searchInputs()[0];
    focus(input);
    press(input, "Escape");
    expect(input.getAttribute("aria-expanded")).toBe("false");
    vi.useRealTimers();
  });

  describe("arrow navigation", () => {
    const keyInput = () => byTestId("filter-key-input") as HTMLInputElement;
    const valueInput = () => byTestId("filter-badge-value-title")!.querySelector("input")!;
    /** Field stop around the input: arrows select it without starting editing. */
    const fieldOf = (input: HTMLElement) => input.closest<HTMLElement>("[data-filter-field]")!;
    const caretAt = (input: HTMLInputElement, position: number) =>
      act(() => input.setSelectionRange(position, position));

    it("selects fields as whole elements and edits them on Enter or Space", () => {
      render(<Harness initial={{ value: [{ ...titleFilter, value: ["shirt"] }], search: "" }} />);
      const input = searchInputs()[0];
      focus(input);

      press(input, "ArrowLeft");
      expect(document.activeElement).toBe(byTestId("filter-badge-remove-title"));
      press(document.activeElement!, "ArrowLeft");
      const valueField = fieldOf(valueInput());
      expect(document.activeElement).toBe(valueField);

      // A selected field is skipped by the arrow as a whole, without moving the caret through the text.
      press(valueField, "ArrowLeft");
      const keyField = fieldOf(keyInput());
      expect(document.activeElement).toBe(keyField);
      press(keyField, "ArrowRight");
      expect(document.activeElement).toBe(valueField);

      press(valueField, "Enter");
      expect(document.activeElement).toBe(valueInput());
      expect(valueInput().selectionStart).toBe("shirt".length);

      // While editing, the arrow moves the caret and leaves the field only from the text edge.
      caretAt(valueInput(), 2);
      press(valueInput(), "ArrowRight");
      expect(document.activeElement).toBe(valueInput());
      press(valueInput(), "Escape");
      expect(document.activeElement).toBe(valueField);

      press(valueField, " ");
      expect(document.activeElement).toBe(valueInput());
      caretAt(valueInput(), "shirt".length);
      press(valueInput(), "ArrowRight");
      expect(document.activeElement).toBe(byTestId("filter-badge-remove-title"));
    });

    it("passes over links and the raw search token", () => {
      render(
        <Harness
          logicalOperators
          initial={{ value: [titleFilter, { ...titleFilter, id: "t2" }], search: "red" }}
        />,
      );
      const input = searchInputs()[0];
      focus(input);
      const visited: (string | null)[] = [];
      for (let step = 0; step < 8; step += 1) {
        press(document.activeElement!, "ArrowLeft");
        const active = document.activeElement as HTMLElement;
        visited.push(
          active.dataset.testid ??
            active.querySelector("[data-testid]")?.getAttribute("data-testid") ??
            active.closest("[data-testid]")?.getAttribute("data-testid") ??
            null,
        );
      }
      expect(visited).toEqual([
        "filter-raw-search-input",
        "filter-link",
        "filter-badge-remove-title",
        "filter-badge-value-title",
        "filter-key-input",
        "filter-link",
        "filter-badge-remove-title",
        "filter-badge-value-title",
      ]);
    });

    it("selects the whole token with Escape and removes it from there", () => {
      render(<Harness initial={{ value: [titleFilter], search: "" }} />);
      const input = searchInputs()[0];
      focus(valueInput());

      // Escape while editing selects the field; a second Escape selects the whole token.
      press(valueInput(), "Escape");
      expect(document.activeElement).toBe(fieldOf(valueInput()));
      press(document.activeElement!, "Escape");
      const token = byTestId("filter-badge-title")!;
      expect(document.activeElement).toBe(token);

      press(token, "Enter");
      expect(document.activeElement).toBe(fieldOf(keyInput()));

      press(document.activeElement!, "Escape");
      expect(document.activeElement).toBe(token);
      press(token, "Delete");
      expect(state.value).toHaveLength(0);
      expect(document.activeElement).toBe(input);
    });

    it("stops on each value tag and opens the menu from a tag", () => {
      const status = (value: string[]): IFilterValue => ({
        id: "s1",
        keyPath: ["status"],
        operator: FilterOperator.In,
        value,
      });
      render(<Harness initial={{ value: [status(["OPEN"])], search: "" }} />);
      const input = searchInputs()[0];
      focus(input);

      press(input, "ArrowLeft");
      const tag = document.activeElement as HTMLElement;
      expect(tag.textContent).toBe("Open");
      expect(tag.tabIndex).toBe(-1);

      press(tag, "ArrowLeft");
      expect(document.activeElement).toBe(fieldOf(keyInput()));
      press(document.activeElement!, "ArrowRight");
      expect(document.activeElement).toBe(tag);

      press(tag, "Enter");
      expect(document.querySelector(".ant-dropdown-menu")).not.toBeNull();
    });

    it("stops on the remove button and removes the filter with Enter", () => {
      render(<Harness initial={{ value: [titleFilter], search: "" }} />);
      const input = searchInputs()[0];
      focus(input);

      press(input, "ArrowLeft");
      const remove = byTestId("filter-badge-remove-title")!;
      expect(document.activeElement).toBe(remove);
      press(remove, "ArrowLeft");
      expect(document.activeElement).toBe(fieldOf(valueInput()));
      press(document.activeElement!, "ArrowRight");
      expect(document.activeElement).toBe(remove);

      // Enter and Space on a button press it, like a click.
      act(() => remove.click());
      expect(state.value).toHaveLength(0);
      expect(document.activeElement).toBe(input);
    });

    it("keeps only the filter input in the Tab order", () => {
      render(
        <Harness logicalOperators initial={{ value: [titleFilter, titleFilter], search: "x" }} />,
      );
      const tabbable = Array.from(
        container.querySelectorAll<HTMLElement>("input, button, [tabindex]"),
      ).filter((element) => element.tabIndex >= 0);
      expect(tabbable).toEqual([searchInputs()[0]]);
    });
  });

  describe("links", () => {
    const title = (id: string, text: string, link?: "or"): IFilterValue => ({
      id,
      keyPath: ["title"],
      operator: FilterOperator.ILike,
      value: [text],
      ...(link ? { link } : {}),
    });
    const fixedStatus: IFilterValue = {
      id: "s",
      keyPath: ["status"],
      operator: FilterOperator.In,
      value: ["OPEN"],
    };
    const links = () =>
      Array.from(document.querySelectorAll<HTMLElement>('[data-testid="filter-link"]'));
    const linkValues = () => links().map((link) => link.dataset.link);

    it("shows AND and OR without translating them", () => {
      render(
        <>
          <Harness
            logicalOperators
            initial={{ value: [title("a", "x"), title("b", "y")], search: "" }}
          />
          <FilterValueTrigger labels={["A", "B"]} aria-label="Values" />
        </>,
        "de",
      );
      expect(links()[0].textContent).toBe("AND");
      expect(
        Array.from(container.querySelectorAll("span")).some(
          (element) => element.textContent === "OR",
        ),
      ).toBe(true);
      click(links()[0]);
      expect(links()[0].textContent).toBe("OR");
      expect(container.textContent).not.toContain("ODER");
      expect(container.textContent).not.toContain("oder");
    });

    it("SC-1lx7: adds a new filter with AND and toggles the link on click", () => {
      render(<Harness logicalOperators initial={{ value: [title("a", "x")], search: "" }} />);
      const input = searchInputs()[0];
      type(input, "Title");
      press(input, "ArrowDown");
      press(input, "ArrowDown");
      press(input, "Enter");
      expect(state.value).toHaveLength(2);
      expect(linkValues()).toEqual(["and"]);

      click(links()[0]);
      expect(linkValues()).toEqual(["or"]);
      expect(state.value[1].link).toBe("or");
      click(links()[0]);
      expect(linkValues()).toEqual(["and"]);
      expect(state.value[1]).not.toHaveProperty("link");
    });

    it("SC-v4r8: shows and toggles the link before and after raw search", () => {
      render(<Harness logicalOperators initial={{ value: [title("a", "x")], search: "shoes" }} />);
      expect(linkValues()).toEqual(["and"]);
      click(links()[0]);
      expect(linkValues()).toEqual(["or"]);

      const input = searchInputs()[0];
      type(input, "new");
      press(input, "Enter");
      type(input, "Title");
      press(input, "ArrowDown");
      press(input, "ArrowDown");
      press(input, "Enter");
      expect(linkValues()).toEqual(["and", "and"]);
      click(links()[1]);
      expect(state.value[1].link).toBe("or");
    });

    it("SC-u3qv: removes the adjacent link with the filter", () => {
      render(
        <Harness
          logicalOperators
          initial={{ value: [title("a", "x"), title("b", "y"), title("c", "z", "or")], search: "" }}
        />,
      );
      expect(linkValues()).toEqual(["and", "or"]);
      click(document.querySelectorAll<HTMLElement>('[data-testid="filter-badge-remove-title"]')[1]);
      expect(state.value.map((filter) => filter.id)).toEqual(["a", "c"]);
      expect(linkValues()).toEqual(["or"]);
    });

    it("does not link fixed filters and hides links without logical operators", () => {
      render(
        <Harness
          logicalOperators
          initial={{ value: [fixedStatus, title("a", "x"), title("b", "y")], search: "" }}
        />,
      );
      expect(linkValues()).toEqual(["and"]);
      act(() => root.unmount());
      root = createRoot(container);
      render(
        <Harness
          logicalOperators={false}
          initial={{ value: [title("a", "x"), title("b", "y")], search: "" }}
        />,
      );
      expect(links()).toHaveLength(0);
    });

    it("hides links by default for consumers without expression handling", () => {
      render(<Harness initial={{ value: [title("a", "x"), title("b", "y")], search: "" }} />);
      expect(links()).toHaveLength(0);
    });

    it("SC-yyfx: shows the filter error", () => {
      render(
        <Harness
          error="admin.core.filters.filterWidget.simplifyFilter"
          initial={{ value: [title("a", "x")], search: "" }}
        />,
      );
      expect(byTestId("filter-error")).not.toBeNull();
    });
  });

  it("collapses relation values after two tags into a +N tag", () => {
    render(
      <FilterValueTrigger labels={["A", "B", "C", "D"]} onOpen={() => {}} aria-label="Select" />,
    );
    const trigger = container.querySelector('[role="group"]')!;
    // Each tag is a separate cursor stop.
    const tags = Array.from(trigger.querySelectorAll<HTMLElement>('[role="button"]'));
    expect(tags.map((node) => node.textContent)).toEqual(["A", "B", "+2"]);
    expect(tags.map((node) => node.getAttribute("aria-label"))).toEqual(["A", "B", "C, D"]);
    expect(tags.every((node) => node.hasAttribute("data-filter-stop"))).toBe(true);
  });
});
