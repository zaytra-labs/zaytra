export function nextCursor(hasMore: boolean, rows: { id?: string }[]) {
  if (!hasMore) {
    return undefined;
  }
  const last = rows.at(-1)?.id;
  if (!last) {
    throw Error("Missing billing page cursor");
  }
  return last;
}
