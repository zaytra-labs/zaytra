/** Run IDs are long; lists and breadcrumbs show both ends. */
export function shortRunId(id: string) {
  return id.length > 14 ? id.slice(0, 8) + "…" + id.slice(-4) : id;
}

export const runPath = (id: string) => "/runs/" + encodeURIComponent(id);
