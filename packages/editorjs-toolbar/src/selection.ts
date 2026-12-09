import type { ToolbarContext, ToolbarSelection } from "./types.js";

export function elementAt(node: Node): Element | null {
  return node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
}

/** Reads the document selection; null if it is outside the holder. */
export function readSelection(holder: HTMLElement): ToolbarSelection | null {
  const native = holder.ownerDocument.getSelection();
  const range = native?.rangeCount ? native.getRangeAt(0) : null;
  if (!range || !holder.contains(range.commonAncestorContainer)) {
    return null;
  }
  const anchor = elementAt(range.startContainer);
  if (!anchor) {
    return null;
  }
  const editable = anchor.closest<HTMLElement>('[contenteditable="true"]');
  return {
    range: range.cloneRange(),
    anchor,
    editable:
      editable && holder.contains(editable) && editable.contains(range.endContainer)
        ? editable
        : null,
  };
}

/** Restores the saved selection into the document; false if its nodes have already been removed from the holder. */
export function restoreSelection(holder: HTMLElement, selection: ToolbarSelection): boolean {
  const { range, editable } = selection;
  if (!holder.contains(range.commonAncestorContainer)) {
    return false;
  }
  editable?.focus({ preventScroll: true });
  const native = holder.ownerDocument.getSelection();
  if (!native) {
    return false;
  }
  native.removeAllRanges();
  native.addRange(range);
  return true;
}

/** Selects the element's content, for example the whole link under the cursor. */
export function selectContents(element: Element): Range {
  const range = element.ownerDocument.createRange();
  range.selectNodeContents(element);
  const native = element.ownerDocument.getSelection();
  native?.removeAllRanges();
  native?.addRange(range);
  return range;
}

/** The link inside which the selection starts. */
export function anchorAt(context: ToolbarContext): HTMLAnchorElement | null {
  const editable = context.selection?.editable;
  const anchor = context.selection?.anchor.closest("a");
  return editable && anchor && editable.contains(anchor) ? anchor : null;
}
