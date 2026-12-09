import type { ToolbarBlock, ToolbarBlockData, ToolbarCommand } from "../types.js";

type BlockDataValue = string | number | boolean;

export interface BlockTypeCommandOptions {
  id: string;
  /** Editor.js tool name from the tools configuration. */
  tool: string;
  /** Fields that distinguish a tool variant, for example { level: 2 } or { style: "ordered" }. */
  data?: Readonly<Record<string, BlockDataValue>>;
  /** Tools from which conversion is allowed; they must have a conversionConfig. */
  sources: readonly string[];
  /** Data fields carried over during conversion, for example alignment. */
  preserve?: readonly string[];
  /**
   * Content of the target block during conversion. blocks.convert() in Editor.js 2.31 cleans
   * the exported string with the target tool's sanitize configuration used as a tag map
   * and loses inline markup; the returned fields replace the import result.
   */
  transfer?(source: ToolbarBlock): Readonly<Record<string, unknown>>;
}

/** Turns the current block into the given type or a variant of the same tool. */
export function blockTypeCommand({
  id,
  tool,
  data = {},
  sources,
  preserve = [],
  transfer,
}: BlockTypeCommandOptions): ToolbarCommand {
  return {
    id,
    isEnabled: ({ block }) =>
      block !== null && (block.name === tool || sources.includes(block.name)),
    isActive: ({ block }) => block?.name === tool && matches(block.data, data),
    async run({ editor, block }) {
      if (!block) {
        return;
      }
      if (block.name === tool) {
        editor.caret.setToBlock(await editor.blocks.update(block.id, data), "end");
        return;
      }
      // Data from the controller snapshot may be stale after the last input.
      const saved = await block.api.save();
      if (!saved) {
        throw new Error(`Block "${block.id}" cannot be saved`);
      }
      const source: ToolbarBlock = { ...block, data: saved.data };
      const changed = await editor.blocks.convert(block.id, tool, {
        ...pick(source.data, preserve),
        ...transfer?.(source),
        ...data,
      });
      editor.caret.setToBlock(changed, "end");
    },
  };
}

export interface BlockFieldCommandOptions {
  id: string;
  field: string;
  value: BlockDataValue;
  /** Value considered set if the field is absent from the block data. */
  defaultValue?: BlockDataValue;
  /** Tools that support the field. */
  tools: readonly string[];
}

/** Sets the value of a block data field, for example alignment. */
export function blockFieldCommand({
  id,
  field,
  value,
  defaultValue,
  tools,
}: BlockFieldCommandOptions): ToolbarCommand {
  return {
    id,
    isEnabled: ({ block }) => block !== null && tools.includes(block.name),
    isActive: ({ block }) => block !== null && (block.data[field] ?? defaultValue) === value,
    async run({ editor, block }) {
      if (!block) {
        return;
      }
      const changed = await editor.blocks.update(block.id, { [field]: value });
      editor.caret.setToBlock(changed, "end");
    },
  };
}

export interface InsertBlockCommandOptions {
  id: string;
  tool: string;
  data?: Readonly<Record<string, unknown>>;
  /** Tool of the block that is inserted next and receives the cursor, for example paragraph. */
  followWith?: string;
}

/** Inserts a block after the current one, or at the end of the document if no block is selected. */
export function insertBlockCommand({
  id,
  tool,
  data = {},
  followWith,
}: InsertBlockCommandOptions): ToolbarCommand {
  return {
    id,
    isEnabled: () => true,
    run({ editor, block }) {
      const index = block
        ? editor.blocks.getBlockIndex(block.id) + 1
        : editor.blocks.getBlocksCount();
      const inserted = editor.blocks.insert(tool, { ...data }, undefined, index, !followWith);
      const target = followWith
        ? editor.blocks.insert(followWith, {}, undefined, index + 1, true)
        : inserted;
      editor.caret.setToBlock(target, followWith ? "start" : "end");
    },
  };
}

function matches(
  data: ToolbarBlockData,
  expected: Readonly<Record<string, BlockDataValue>>,
): boolean {
  return Object.entries(expected).every(([key, value]) => data[key] === value);
}

function pick(data: ToolbarBlockData, keys: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(
    keys.filter((key) => data[key] !== undefined).map((key) => [key, data[key]]),
  );
}
