import { moveCaretToEnd } from "./move-caret-to-end";

/**
 * Arrow-key navigation along the filter bar. Cursor stops are token parts (key, operator,
 * value), connectives, the search token and the filter input field; they are marked with
 * `data-filter-stop` and ordered by DOM. Only the filter input field stays in the Tab order.
 *
 * Text fields inside the bar are wrapped in a field stop (`data-filter-field`): arrows select
 * the whole field, Enter or Space starts editing, Escape returns to the field selection.
 */
export const FILTER_STOP_ATTRIBUTE = "data-filter-stop";
export const FILTER_FIELD_ATTRIBUTE = "data-filter-field";
export const FILTER_TOKEN_ATTRIBUTE = "data-filter-token";

/** Cursor stop props: the element is reachable with arrows but not via Tab. */
export const filterStopProps = { [FILTER_STOP_ATTRIBUTE]: "", tabIndex: -1 } as const;

/** Editing the selected field: focus in the nested input, caret at the end, as on click. */
export function editFilterField(field: HTMLElement) {
  const input = field.querySelector("input");
  if (input && !input.disabled) {
    input.focus();
    moveCaretToEnd(input);
  }
}

/** Arrows between stops; fields with their own key handling pass them on to the filter bar. */
export const isFilterArrowKey = (key: string) => key === "ArrowLeft" || key === "ArrowRight";

const STOP_SELECTOR = `[${FILTER_STOP_ATTRIBUTE}]`;

/** Caret at the text edge in the direction of movement; always for buttons and read-only fields. */
function isCaretAtEdge(target: HTMLElement, direction: -1 | 1) {
  if (!(target instanceof HTMLInputElement) || target.readOnly) {
    return true;
  }
  const { selectionStart, selectionEnd, value } = target;
  if (selectionStart === null || selectionEnd === null) {
    return true;
  }
  return (
    selectionStart === selectionEnd &&
    (direction < 0 ? selectionStart === 0 : selectionEnd === value.length)
  );
}

/**
 * Focuses a stop. A bar field is selected as a whole without editing; in the filter input field,
 * entering from the left puts the caret at the start of the text, from the right at the end.
 */
export function focusFilterStop(stop: HTMLElement, caret: "start" | "end") {
  stop.focus();
  if (stop instanceof HTMLInputElement && !stop.readOnly) {
    const position = caret === "start" ? 0 : stop.value.length;
    stop.setSelectionRange(position, position);
  }
}

/**
 * Handles navigation keys inside `root`: `←` / `→` on a selected element or at the edge of
 * editable text move to the adjacent stop; `Enter` / Space on a selected field
 * start editing; `Escape` while editing selects the field, and on a selected token part
 * selects the whole token; `Enter` / `→` on a selected token move to its first part. Returns
 * `true` if the key was handled.
 */
export function handleFilterNavigationKey(root: HTMLElement, event: KeyboardEvent) {
  const target = event.target;
  // Events from portals (menu, calendar) bubble up the React tree and do not belong here.
  if (event.defaultPrevented || !(target instanceof HTMLElement) || !root.contains(target)) {
    return false;
  }
  // Shift + arrow selects text; other modifiers are left to the browser and the system.
  if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) {
    return false;
  }
  const stops = Array.from(root.querySelectorAll<HTMLElement>(STOP_SELECTOR));
  const token = target.closest<HTMLElement>(`[${FILTER_TOKEN_ATTRIBUTE}]`);

  if (token === target) {
    const first = stops.findIndex((stop) => token.contains(stop));
    const next =
      event.key === "ArrowRight" || event.key === "Enter"
        ? stops[first]
        : event.key === "ArrowLeft"
          ? stops[first - 1]
          : undefined;
    if (next) {
      focusFilterStop(next, event.key === "ArrowLeft" ? "end" : "start");
      return true;
    }
    return false;
  }

  const index = stops.findIndex((stop) => stop.contains(target));
  if (index < 0) {
    return false;
  }

  const stop = stops[index];
  if (stop.hasAttribute(FILTER_FIELD_ATTRIBUTE)) {
    if (stop === target && (event.key === "Enter" || event.key === " ")) {
      editFilterField(stop);
      return true;
    }
    if (stop !== target && event.key === "Escape") {
      stop.focus();
      return true;
    }
  }

  if (event.key === "Escape" && token) {
    token.focus();
    return true;
  }

  const direction = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
  const next = direction ? stops[index + direction] : undefined;
  if (direction && next && isCaretAtEdge(target, direction)) {
    focusFilterStop(next, direction < 0 ? "end" : "start");
    return true;
  }
  return false;
}
