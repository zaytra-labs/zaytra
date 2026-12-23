/** One path parameter of a module page; a catch-all parameter is not used by Ops pages. */
export function routeParam(value: string | string[] | undefined) {
  return typeof value === "string" ? value : "";
}
