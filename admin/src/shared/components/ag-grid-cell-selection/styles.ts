export const selectionStyles = {
  selectableCell:
    "w-full h-full flex items-center cursor-default select-none [transition:background-color_0.1s,_box-shadow_0.1s]",
  selected: "bg-primary/5 shadow-[inset_0_0_0_2px_var(--primary)]",
};

/**
 * Global styles to apply to body during selection
 * Prevents text selection while dragging
 */
export const SELECTING_BODY_CLASS = "ag-grid-cell-selecting";

export const globalSelectingStyles = `
  body.${SELECTING_BODY_CLASS} {
    user-select: none !important;
    -webkit-user-select: none !important;
  }
`;
