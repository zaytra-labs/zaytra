const ELLIPSIS = "...";

/** Crops a long label in the middle: `Very...name`. */
export function cropLabelMiddle(label: string, maxLength = 20): string {
  if (label.length <= maxLength) {
    return label;
  }
  const visible = Math.max(maxLength - ELLIPSIS.length, 2);
  const head = Math.ceil(visible / 2);
  const tail = visible - head;
  const start = label.slice(0, head).trimEnd();
  const end = label.slice(label.length - tail).trimStart();
  return `${start}${ELLIPSIS}${end}`;
}
