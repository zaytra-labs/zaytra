import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createToolbarController } from "./controller.js";
import type { AnyToolbarCommand, ToolbarController, ToolbarEditor, ToolbarState } from "./types.js";

export interface UseToolbarControllerOptions {
  /** null until Editor.js has completed isReady. */
  editor: ToolbarEditor | null;
  holder: HTMLElement | null;
  /** Stable list of commands: changing the reference recreates the controller. */
  commands: readonly AnyToolbarCommand[];
  onMutation?(mutation: Promise<void>): void;
}

/** Creates a controller for the lifetime of the editor instance. */
export function useToolbarController({
  editor,
  holder,
  commands,
  onMutation,
}: UseToolbarControllerOptions): ToolbarController | null {
  const [controller, setController] = useState<ToolbarController | null>(null);
  const onMutationRef = useRef(onMutation);
  onMutationRef.current = onMutation;

  useEffect(() => {
    if (!editor || !holder) {
      return;
    }
    const created = createToolbarController({
      editor,
      holder,
      commands,
      onMutation: (mutation) => onMutationRef.current?.(mutation),
    });
    setController(created);
    return () => {
      created.destroy();
      setController((current) => (current === created ? null : current));
    };
  }, [editor, holder, commands]);

  return controller;
}

/** Subscribes the component to the controller state. */
export function useToolbarState(controller: ToolbarController): ToolbarState {
  return useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);
}
