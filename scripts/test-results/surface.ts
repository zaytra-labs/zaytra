/** Use the same literal surface declarations with Jest and node:test as with Playwright.
 * A contract test links the operation. Only an observed call counts as an execution. */
export function bindSurfaceTest(
  register: (title: string, run: () => void | Promise<void>) => unknown,
) {
  return (
    { surface, title }: { surface: string; title: string },
    run: () => void | Promise<void>,
  ) => register(`${surface} ${title}`, run);
}
