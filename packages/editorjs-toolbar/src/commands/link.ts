import { anchorAt, selectContents } from "../selection.js";
import type { ToolbarCommand } from "../types.js";
import { execute } from "./inline.js";

export class InvalidHrefError extends Error {
  constructor(readonly href: string) {
    super("Link address is not allowed");
    this.name = "InvalidHrefError";
  }
}

export interface LinkCommandOptions {
  id?: string;
  /** URL check; must match the blocks' sanitize configuration. */
  validateHref(href: string): boolean;
}

/**
 * Creates, changes or removes a link. The argument is the new URL or null to remove the link.
 * If the selection starts inside a link, the command acts on the whole link.
 * value() returns the href of the link under the cursor.
 */
export function linkCommand({
  id = "link",
  validateHref,
}: LinkCommandOptions): ToolbarCommand<string | null> {
  return {
    id,
    isEnabled: (context) =>
      context.selection?.editable != null &&
      (!context.selection.range.collapsed || anchorAt(context) !== null),
    isActive: (context) => anchorAt(context) !== null,
    value: (context) => anchorAt(context)?.getAttribute("href") ?? null,
    run(context, href) {
      if (!context.selection?.editable) {
        return;
      }
      const anchor = anchorAt(context);
      const address = href?.trim() ?? null;
      if (address !== null && !validateHref(address)) {
        throw new InvalidHrefError(address);
      }
      if (anchor) {
        selectContents(anchor);
      }
      if (address !== null) {
        execute(context, "createLink", address);
      } else if (anchor) {
        execute(context, "unlink");
      }
    },
  };
}
