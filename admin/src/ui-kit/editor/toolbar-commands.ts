import {
  blockFieldCommand,
  blockTypeCommand,
  inlineCommand,
  insertBlockCommand,
  linkCommand,
  type ToolbarBlock,
} from "@zaytra/editorjs-toolbar";
import { isSafeRichTextHref, type RichTextAlignment } from "@zaytra/rich-text";

// Tool names match the tools keys in editor-core.
const TEXT_BLOCKS = ["paragraph", "header", "list"];

function listContents(items: unknown): string[] {
  if (!Array.isArray(items)) {
    return [];
  }
  return items.flatMap((item: { content?: unknown; items?: unknown }) => [
    typeof item.content === "string" ? item.content : "",
    ...listContents(item.items),
  ]);
}

/** Inline HTML of a block; list items are separated by a line break. */
function blockHtml(block: ToolbarBlock): string {
  if (block.name === "list") {
    return listContents(block.data.items).join("<br>");
  }
  return typeof block.data.text === "string" ? block.data.text : "";
}

// Editor.js loses inline markup on conversion, so the content is carried over explicitly.
const transferTo = (tool: string) =>
  tool === "list"
    ? (source: ToolbarBlock) => ({ items: [{ content: blockHtml(source), meta: {}, items: [] }] })
    : (source: ToolbarBlock) => ({ text: blockHtml(source) });

const blockType = (id: string, tool: string, data?: Record<string, string | number>) =>
  blockTypeCommand({
    id,
    tool,
    data,
    sources: TEXT_BLOCKS,
    preserve: ["align"],
    transfer: transferTo(tool),
  });

const alignment = (value: RichTextAlignment) =>
  blockFieldCommand({
    id: `align-${value}`,
    field: "align",
    value,
    defaultValue: "left",
    tools: TEXT_BLOCKS,
  });

export const toolbarCommands = {
  paragraph: blockType("paragraph", "paragraph"),
  h1: blockType("h1", "header", { level: 1 }),
  h2: blockType("h2", "header", { level: 2 }),
  h3: blockType("h3", "header", { level: 3 }),
  h4: blockType("h4", "header", { level: 4 }),
  unordered: blockType("unordered", "list", { style: "unordered" }),
  ordered: blockType("ordered", "list", { style: "ordered" }),
  bold: inlineCommand({ id: "bold", command: "bold" }),
  italic: inlineCommand({ id: "italic", command: "italic" }),
  strikethrough: inlineCommand({ id: "strikethrough", command: "strikeThrough" }),
  underline: inlineCommand({ id: "underline", command: "underline" }),
  clearFormatting: inlineCommand({
    id: "clearFormatting",
    command: "removeFormat",
    stateful: false,
  }),
  link: linkCommand({ validateHref: isSafeRichTextHref }),
  left: alignment("left"),
  center: alignment("center"),
  right: alignment("right"),
  justify: alignment("justify"),
  divider: insertBlockCommand({ id: "divider", tool: "delimiter", followWith: "paragraph" }),
};

export const toolbarCommandList = Object.values(toolbarCommands);
