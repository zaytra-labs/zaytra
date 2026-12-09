import type { API, BlockAPI } from "@editorjs/editorjs";

/** The part of the Editor.js API used by the controller and commands; an EditorJS instance satisfies it. */
export type ToolbarEditor = Pick<API, "blocks" | "caret">;

export type ToolbarBlockData = Readonly<Record<string, unknown>>;

export interface ToolbarSelection {
  /** Copy of the range captured at the moment of the last selection inside the holder. */
  readonly range: Range;
  /** Element in which the range starts. */
  readonly anchor: Element;
  /** The contenteditable containing the whole range; null if the range crosses a field boundary. */
  readonly editable: HTMLElement | null;
}

export interface ToolbarBlock {
  readonly api: BlockAPI;
  readonly id: string;
  readonly name: string;
  /** Data from BlockAPI.save(), not from the DOM of a specific plugin. */
  readonly data: ToolbarBlockData;
}

export interface ToolbarContext {
  readonly editor: ToolbarEditor;
  readonly holder: HTMLElement;
  readonly selection: ToolbarSelection | null;
  /** Block that fully contains the selection. */
  readonly block: ToolbarBlock | null;
}

export interface ToolbarCommand<TArgument = void> {
  readonly id: string;
  isEnabled(context: ToolbarContext): boolean;
  isActive?(context: ToolbarContext): boolean;
  /** Current command value, for example the href of the link under the cursor. */
  value?(context: ToolbarContext): string | null;
  run(context: ToolbarContext, argument: TArgument): void | Promise<void>;
}

// The registry stores commands with different arguments; argument typing is preserved in controller.run().
export type AnyToolbarCommand = ToolbarCommand<any>;

export interface ToolbarCommandState {
  readonly enabled: boolean;
  readonly active: boolean;
  readonly value: string | null;
}

export interface ToolbarState {
  /** The selection is in the editor or held via hold(). */
  readonly hasSelection: boolean;
  readonly busy: boolean;
  /** Error of the last command; reset on the next run. */
  readonly error: unknown;
  readonly commands: Readonly<Record<string, ToolbarCommandState>>;
}

export type ToolbarCommandArguments<TArgument> = [TArgument] extends [void] ? [] : [TArgument];

export interface ToolbarController {
  getState(): ToolbarState;
  subscribe(listener: () => void): () => void;
  /** Restores the selection and runs the command. Returns false if the command was not executed. */
  run<TArgument>(
    command: ToolbarCommand<TArgument>,
    ...argument: ToolbarCommandArguments<TArgument>
  ): Promise<boolean>;
  /** Re-reads the selection; called automatically on selectionchange. */
  refresh(): void;
  /** Focus inside the surface (toolbar, popup) does not reset the saved selection. */
  addSurface(element: HTMLElement): () => void;
  /** Holds the selection while a popup outside the surface is open. Returns a release function. */
  hold(): () => void;
  destroy(): void;
}

export interface ToolbarControllerOptions {
  editor: ToolbarEditor;
  holder: HTMLElement;
  commands: readonly AnyToolbarCommand[];
  /**
   * Called synchronously before the DOM changes. The Promise always resolves successfully, so the host can
   * queue saving the document after the command.
   */
  onMutation?(mutation: Promise<void>): void;
}
