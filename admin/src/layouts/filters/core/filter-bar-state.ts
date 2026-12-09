import type { IFilterValue } from "./types";

/**
 * Position of the text search token among filters. `end` means after all filters (search set
 * externally or restored from the URL); `after` means right after filter `id`, or at the start when `null`.
 */
export type SearchAnchor = { kind: "end" } | { kind: "after"; id: string | null };

export interface FilterBarState {
  open: boolean;
  /** Text in the input field; non-empty text switches the popover to autocomplete mode. */
  query: string;
  /** Active list item (virtual focus); -1 means none is active. */
  activeIndex: number;
  searchAnchor: SearchAnchor;
  /** Edited search text before it is applied; `null` means no editing. */
  searchDraft: string | null;
  /** Filter whose control receives focus on mount. */
  autoFocusId: string | null;
}

export type FilterBarAction =
  | { type: "open" }
  | { type: "close" }
  | { type: "setQuery"; query: string }
  | { type: "setActive"; index: number }
  | { type: "filterAdded"; id: string }
  | { type: "filterRemoved"; id: string; previousId: string | null }
  | { type: "filterReplaced"; id: string; nextId: string }
  | { type: "searchApplied"; afterId: string | null }
  | { type: "searchDraftChanged"; text: string }
  | { type: "searchDraftCommitted" }
  | { type: "searchRemoved" };

export const initialFilterBarState: FilterBarState = {
  open: false,
  query: "",
  activeIndex: -1,
  searchAnchor: { kind: "end" },
  searchDraft: null,
  autoFocusId: null,
};

const closed = (state: FilterBarState): FilterBarState => ({
  ...state,
  open: false,
  activeIndex: -1,
});

export function filterBarReducer(state: FilterBarState, action: FilterBarAction): FilterBarState {
  switch (action.type) {
    case "open":
      return state.open ? state : { ...state, open: true };
    case "close":
      return closed(state);
    case "setQuery":
      return { ...state, open: true, query: action.query, activeIndex: -1 };
    case "setActive":
      return state.activeIndex === action.index && state.open
        ? state
        : { ...state, open: true, activeIndex: action.index };
    case "filterAdded":
      return { ...closed(state), query: "", autoFocusId: action.id };
    case "filterRemoved": {
      const { searchAnchor } = state;
      if (searchAnchor.kind === "after" && searchAnchor.id === action.id) {
        return { ...state, searchAnchor: { kind: "after", id: action.previousId } };
      }
      return state;
    }
    case "filterReplaced": {
      const { searchAnchor } = state;
      const anchored = searchAnchor.kind === "after" && searchAnchor.id === action.id;
      return {
        ...state,
        autoFocusId: action.nextId,
        searchAnchor: anchored ? { kind: "after", id: action.nextId } : searchAnchor,
      };
    }
    case "searchApplied":
      return {
        ...closed(state),
        query: "",
        searchAnchor: { kind: "after", id: action.afterId },
        searchDraft: null,
      };
    case "searchDraftChanged":
      return { ...closed(state), searchDraft: action.text };
    case "searchDraftCommitted":
      return state.searchDraft === null ? state : { ...state, searchDraft: null };
    case "searchRemoved":
      return { ...state, searchAnchor: { kind: "end" }, searchDraft: null };
  }
}

/** Index in `filters` before which the search token is displayed. */
export function getSearchPosition(anchor: SearchAnchor, filters: IFilterValue[]): number {
  if (anchor.kind === "end") {
    return filters.length;
  }
  if (anchor.id === null) {
    return 0;
  }
  const index = filters.findIndex((filter) => filter.id === anchor.id);
  return index < 0 ? filters.length : index + 1;
}

/**
 * Next available list item, wrapping around; without an active item, the first or the last one.
 * Returns -1 if there are no available items.
 */
export function getNextActiveIndex(current: number, delta: 1 | -1, enabled: boolean[]): number {
  const count = enabled.length;
  let index = current < 0 ? (delta > 0 ? -1 : count) : current;
  for (let step = 0; step < count; step++) {
    index = (index + delta + count) % count;
    if (enabled[index]) {
      return index;
    }
  }
  return -1;
}
