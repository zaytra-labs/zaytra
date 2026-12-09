import type { ToolbarCommand, ToolbarContext } from "../types.js";

export interface InlineCommandOptions {
  id: string;
  /** document.execCommand command name: bold, italic, underline, strikeThrough, removeFormat. */
  command: string;
  /** false for stateless actions, for example removeFormat. */
  stateful?: boolean;
}

/**
 * Inline formatting of the selected text.
 *
 * The browser picks the tag itself: Chromium creates b, i, u and strike. The blocks' sanitize configuration
 * and the server contract must accept these tags or normalize them to the canonical ones.
 */
export function inlineCommand({
  id,
  command,
  stateful = true,
}: InlineCommandOptions): ToolbarCommand {
  return {
    id,
    isEnabled: (context) => context.selection?.editable != null,
    isActive: (context) => stateful && context.holder.ownerDocument.queryCommandState(command),
    run(context) {
      if (!context.selection?.editable) {
        return;
      }
      execute(context, command);
    },
  };
}

/** Runs the command on the document's current selection and notifies Editor.js about the block change. */
export function execute(context: ToolbarContext, command: string, value?: string): void {
  context.holder.ownerDocument.execCommand(command, false, value);
  context.block?.api.dispatchChange();
}
