// @vitest-environment jsdom
import { StrictMode, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { IntlProvider } from "react-intl";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createEntityPickerRelationControl } from "./entity-picker-relation-control";

const push = vi.hoisted(() => vi.fn());
vi.mock("@/layouts/modals", () => ({ useModalStack: () => ({ push }) }));
vi.mock("@/layouts/filters", () => ({
  FilterValueTrigger: ({ labels, onOpen }: { labels: string[]; onOpen: () => void }) => (
    <span role="button" onClick={onOpen} onKeyDown={(event) => event.key === "Enter" && onOpen()}>
      {labels.length ? labels.join(" or ") : '""'}
    </span>
  ),
}));

const RelationControl = createEntityPickerRelationControl(() => new Map());
let container: HTMLDivElement;
let root: Root;

function render(autoFocus = false, value: string[] = []) {
  act(() => {
    root.render(
      <StrictMode>
        <IntlProvider
          locale="en"
          messages={{ "admin.core.filters.filterWidget.filterValueControl.select": "Select..." }}
        >
          <RelationControl
            entity="tag"
            value={value}
            onChange={() => {}}
            isMultiple
            autoFocus={autoFocus}
          />
        </IntlProvider>
      </StrictMode>,
    );
  });
}

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
  push.mockClear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("entity picker relation control", () => {
  it("shows an empty value and opens the picker on click", () => {
    render();
    const trigger = container.querySelector('[role="button"]') as HTMLElement;
    expect(trigger.textContent).toBe('""');
    act(() => trigger.click());
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("opens a newly added filter once in StrictMode", () => {
    render(true);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("shows selected values as tags in a container and opens the picker", () => {
    render(false, ["tag-id"]);
    const trigger = container.querySelector('[role="button"]') as HTMLElement;
    expect(trigger.textContent).toBe("…");
    act(() => trigger.click());
    expect(push).toHaveBeenCalledTimes(1);
    act(() => {
      trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(push).toHaveBeenCalledTimes(2);
  });
});
