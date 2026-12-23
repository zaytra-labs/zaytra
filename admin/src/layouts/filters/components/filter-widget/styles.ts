/** Display of an empty or unselected filter value. */
export const EMPTY_VALUE_PLACEHOLDER = '""';

/**
 * Geometry of the filter bar: controls are 32px (`h-8`), the inner token rows 30px (the token has a
 * 1px border), value fields and the operator 24px (`h-6`). Lists scroll after 420px.
 */
const LIST_MAX_HEIGHT = "max-h-[min(420px,calc(100dvh-200px))]";

/** Width follows the entered text (`field-sizing`), with a fixed fallback. */
const autoWidthInput =
  "w-auto min-w-4 [field-sizing:content] not-supports-[field-sizing:content]:w-[12ch]";

/**
 * Text field inside the filter bar (borderless): focus is shown by the token and the container, so
 * the field has no ring of its own.
 */
export const fieldInputClass =
  "h-[30px] rounded-sm border-0 bg-transparent px-0.5 py-0 text-sm shadow-none outline-none focus-visible:ring-0 dark:bg-transparent";

/**
 * Background on hover and focus; a field selected with arrows (focus on its wrapper) looks the same.
 * The `""` hint marks an empty value; while typing, only the cursor remains.
 */
const fieldBase =
  "rounded-sm transition-colors duration-200 focus:placeholder:text-transparent [&_input:focus]:placeholder:text-transparent";

export const filterStyles = {
  widgetContainer:
    "box-border flex min-h-9 w-fit max-w-full min-w-60 cursor-text flex-wrap items-center gap-1 rounded-md border border-input bg-card p-px shadow-xs transition-[border-color] duration-200 has-[[data-filter-query-input]:focus]:border-foreground data-[invalid=true]:border-destructive",

  error: "flex-[0_1_auto] px-2",

  /** AND / OR connective: arrow focus is highlighted with a background, like hover, without a focus ring. */
  linkButton:
    "h-6 shrink-0 px-1 uppercase text-muted-foreground outline-none focus:bg-muted focus-visible:ring-0",

  searchIcon: "box-content size-4 shrink-0 px-2 text-muted-foreground",

  searchInput: "w-0 min-w-[180px] flex-[1_1_0] ps-2.5",

  rawSearchInput: `${autoWidthInput} h-[30px] max-w-full flex-none`,

  autoWidthInput,

  list: `min-h-0 overflow-y-auto ${LIST_MAX_HEIGHT}`,

  autocomplete: "w-[min(360px,calc(100vw-32px))]",

  picker: "w-[min(380px,calc(100vw-32px))]",

  option:
    "flex cursor-pointer flex-col gap-0.5 rounded-sm px-2 py-1.5 hover:bg-muted data-[active=true]:bg-muted",

  row: "box-border flex h-8 cursor-pointer items-center gap-2 overflow-hidden px-2 py-1 [&+&]:border-t [&+&]:border-border hover:bg-muted data-[active=true]:bg-muted aria-disabled:cursor-default aria-disabled:opacity-60",

  rowLabel: "min-w-0 flex-1",

  rowType: "ms-auto shrink-0 text-end text-xs text-muted-foreground",

  token:
    "box-border flex h-8 shrink-0 cursor-default items-center overflow-hidden rounded-md border-[0.5px] border-muted-foreground/60 bg-card outline-none focus:border-foreground",

  tokenLabel: "flex h-[30px] items-center ps-1",

  tokenOperator: "flex h-[30px] items-center ps-1",

  /** On the right, the same offset from the token edge as on the left of the filter field. */
  tokenValue:
    "flex h-[30px] items-center px-1 [&_[data-filter-editable-value]]:cursor-pointer [&_[data-filter-editable-value]_input]:cursor-pointer",

  /** The operator is always neutral; hover and focus are shown with a background, without a focus ring. */
  operatorButton:
    "h-6 min-w-6 border-input px-1.5 font-normal text-foreground shadow-none outline-none focus-visible:ring-0 data-[filter-stop]:hover:bg-muted data-[filter-stop]:focus:bg-muted data-[filter-stop]:active:bg-muted",

  operatorMenu: "min-w-40",

  optionsMenu: `min-w-50 overflow-y-auto ${LIST_MAX_HEIGHT}`,

  optionsTrigger: "inline-flex",

  symbolicOperator: "font-mono",

  /** Filter removal; arrow focus is highlighted with a background, like hover, without a focus ring. */
  removeButton:
    "ms-1 h-6 w-auto min-w-0 px-0 text-muted-foreground outline-none hover:text-foreground focus:bg-muted focus:text-foreground focus-visible:ring-0",

  /** Text field wrapper as a cursor stop; it is not visible itself, the field inside is highlighted. */
  fieldStop: "inline-flex rounded-sm outline-none",

  /** Filter bar field: the background appears on hover and focus. */
  field: `${fieldBase} hover:bg-muted focus-within:bg-muted focus:bg-muted [[data-filter-field]:focus_&]:bg-muted`,

  /** The left part of the token opens the filter picker rather than positioning the cursor with the mouse. */
  keyField: "cursor-pointer [&_input]:cursor-pointer",

  /** Filter value field: background in the value color, like tags; the empty hint uses the value color. */
  valueField: `${fieldBase} hover:bg-primary/5 focus-within:bg-primary/5 focus:bg-primary/5 [[data-filter-field]:focus_&]:bg-primary/5 text-primary placeholder:text-primary [&_input]:text-primary [&_input]:placeholder:text-primary`,

  valueTrigger:
    "inline-flex h-6 min-w-4 cursor-pointer items-center whitespace-nowrap px-0.5 text-primary outline-none",

  valueTag:
    "box-border inline-flex h-6 items-center whitespace-nowrap rounded-sm px-1.5 text-primary transition-colors duration-200 hover:bg-primary/5 focus:bg-primary/5 focus:outline-none",

  valueTags: "inline-flex items-center gap-1",

  valueSeparator: "mx-0.5 whitespace-nowrap",
};
