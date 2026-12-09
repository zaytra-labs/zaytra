import type { BlockAPI } from "@editorjs/editorjs";
import { readSelection, restoreSelection } from "./selection.js";
import type {
  AnyToolbarCommand,
  ToolbarBlock,
  ToolbarBlockData,
  ToolbarCommand,
  ToolbarCommandArguments,
  ToolbarCommandState,
  ToolbarContext,
  ToolbarController,
  ToolbarControllerOptions,
  ToolbarSelection,
  ToolbarState,
} from "./types.js";

const EMPTY_DATA: ToolbarBlockData = Object.freeze({});

export function createToolbarController(options: ToolbarControllerOptions): ToolbarController {
  const { editor, holder, onMutation } = options;
  const document = holder.ownerDocument;
  const commands = new Map<string, AnyToolbarCommand>();
  for (const command of options.commands) {
    if (commands.has(command.id)) {
      throw new Error(`Duplicate toolbar command "${command.id}"`);
    }
    commands.set(command.id, command);
  }

  const listeners = new Set<() => void>();
  const surfaces = new Set<HTMLElement>();
  // Block data is read via save() and cached until the next change to the editor DOM.
  const blockData = new Map<string, ToolbarBlockData>();
  const loading = new Map<string, Promise<ToolbarBlockData>>();
  let dataVersion = 0;
  let generation = 0;
  let holds = 0;
  let destroyed = false;
  let busy = false;
  let error: unknown = null;
  let context: ToolbarContext = { editor, holder, selection: null, block: null };
  let snapshot = commandStates(context);
  let state = createState();

  function commandStates(current: ToolbarContext): Record<string, ToolbarCommandState> {
    return Object.fromEntries(
      [...commands.values()].map((command) => {
        const enabled = command.isEnabled(current);
        return [
          command.id,
          {
            enabled,
            active: enabled && (command.isActive?.(current) ?? false),
            value: enabled ? (command.value?.(current) ?? null) : null,
          },
        ];
      }),
    );
  }

  function createState(): ToolbarState {
    return {
      hasSelection: context.selection !== null,
      busy,
      error,
      commands: busy
        ? Object.fromEntries(
            Object.entries(snapshot).map(([id, command]) => [id, { ...command, enabled: false }]),
          )
        : snapshot,
    };
  }

  function publish() {
    const next = createState();
    if (sameState(state, next)) {
      return;
    }
    state = next;
    for (const listener of listeners) {
      listener();
    }
  }

  function commit(selection: ToolbarSelection | null, block: ToolbarBlock | null) {
    context = { editor, holder, selection, block };
    // Command state is captured together with the selection: later the document may point to a popup.
    snapshot = commandStates(context);
    publish();
  }

  function retainsSelection() {
    const active = document.activeElement;
    return (
      holds > 0 || (active !== null && [...surfaces].some((surface) => surface.contains(active)))
    );
  }

  function loadData(block: BlockAPI): Promise<ToolbarBlockData> {
    const pending = loading.get(block.id);
    if (pending) {
      return pending;
    }
    const version = dataVersion;
    const load = block
      .save()
      .then((saved) => {
        const data = saved ? Object.freeze({ ...saved.data }) : EMPTY_DATA;
        // A response started before the DOM change is not cached.
        if (version === dataVersion) {
          blockData.set(block.id, data);
        }
        return data;
      })
      .finally(() => {
        if (loading.get(block.id) === load) {
          loading.delete(block.id);
        }
      });
    loading.set(block.id, load);
    return load;
  }

  // The selection and the block are published together so a command does not get a new range with an old block.
  async function commitLoaded(ticket: number, selection: ToolbarSelection, api: BlockAPI) {
    const data = await loadData(api).catch(() => EMPTY_DATA);
    if (!destroyed && ticket === generation) {
      commit(selection, toBlock(api, data));
    }
  }

  function refresh() {
    if (destroyed) {
      return;
    }
    const ticket = ++generation;
    const selection = readSelection(holder);
    if (!selection) {
      if (!retainsSelection()) {
        commit(null, null);
      }
      return;
    }
    const api = blockAt(selection);
    if (!api) {
      commit(selection, null);
      return;
    }
    const cached = blockData.get(api.id);
    if (cached) {
      commit(selection, toBlock(api, cached));
      return;
    }
    void commitLoaded(ticket, selection, api);
  }

  function blockAt(selection: ToolbarSelection): BlockAPI | null {
    if (!(selection.anchor instanceof HTMLElement)) {
      return null;
    }
    const block = editor.blocks.getBlockByElement(selection.anchor);
    return block?.holder.contains(selection.range.endContainer) ? block : null;
  }

  function invalidate() {
    dataVersion += 1;
    blockData.clear();
    loading.clear();
  }

  // Changing text, format, level, or converting a block changes the DOM inside the holder.
  // Attributes are not observed: Editor.js constantly toggles focus and hover classes.
  let invalidation = false;
  const observer = new MutationObserver(() => {
    invalidate();
    if (invalidation) {
      return;
    }
    invalidation = true;
    queueMicrotask(() => {
      invalidation = false;
      refresh();
    });
  });
  observer.observe(holder, { childList: true, characterData: true, subtree: true });
  document.addEventListener("selectionchange", refresh);
  refresh();

  async function run<TArgument>(
    command: ToolbarCommand<TArgument>,
    ...[argument]: ToolbarCommandArguments<TArgument>
  ): Promise<boolean> {
    if (commands.get(command.id) !== command) {
      throw new Error(`Toolbar command "${command.id}" is not registered`);
    }
    if (destroyed || busy || !snapshot[command.id]?.enabled) {
      return false;
    }
    const current = context;
    busy = true;
    error = null;
    publish();
    const mutation = Promise.resolve().then(() => {
      const selection =
        current.selection && restoreSelection(holder, current.selection) ? current.selection : null;
      return command.run({ ...current, selection }, argument as TArgument);
    });
    onMutation?.(
      mutation.then(
        () => undefined,
        () => undefined,
      ),
    );
    try {
      await mutation;
      return true;
    } catch (failure) {
      error = failure;
      return false;
    } finally {
      busy = false;
      invalidate();
      if (!destroyed) {
        publish();
        refresh();
      }
    }
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    run,
    refresh,
    addSurface(element) {
      surfaces.add(element);
      return () => surfaces.delete(element);
    },
    hold() {
      holds += 1;
      let released = false;
      return () => {
        if (released) {
          return;
        }
        released = true;
        holds -= 1;
        refresh();
      };
    },
    destroy() {
      if (destroyed) {
        return;
      }
      destroyed = true;
      observer.disconnect();
      document.removeEventListener("selectionchange", refresh);
      listeners.clear();
      surfaces.clear();
    },
  };
}

function toBlock(api: BlockAPI, data: ToolbarBlockData): ToolbarBlock {
  return { api, id: api.id, name: api.name, data };
}

function sameState(left: ToolbarState, right: ToolbarState): boolean {
  if (
    left.hasSelection !== right.hasSelection ||
    left.busy !== right.busy ||
    left.error !== right.error
  ) {
    return false;
  }
  const ids = Object.keys(right.commands);
  if (ids.length !== Object.keys(left.commands).length) {
    return false;
  }
  return ids.every((id) => {
    const a = left.commands[id];
    const b = right.commands[id];
    return (
      a !== undefined &&
      b !== undefined &&
      a.enabled === b.enabled &&
      a.active === b.active &&
      a.value === b.value
    );
  });
}
