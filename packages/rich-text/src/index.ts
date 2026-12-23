import { parseFragment, type DefaultTreeAdapterMap } from "parse5";

export const RICH_TEXT_VERSION = "1.2.0";
export const RICH_TEXT_LIMITS = Object.freeze({
  bytes: 1024 * 1024,
  nodes: 10_000,
  depth: 32,
  blocks: 1_000,
  inlineBytes: 65_536,
});
export interface RichTextDiagnostic {
  readonly code:
    | "UNSAFE_CONTENT_REMOVED"
    | "UNSUPPORTED_STRUCTURE"
    | "UNSAFE_URL_REMOVED"
    | "ATTRIBUTES_REMOVED";
}
export class RichTextError extends Error {
  constructor(
    readonly code: "RICH_TEXT_LIMIT_EXCEEDED" | "INVALID_RICH_TEXT" | "UNREPRESENTABLE_CONTENT",
  ) {
    super(code);
    this.name = "RichTextError";
  }
}
export interface ListItem {
  readonly content: string;
  readonly meta: Record<string, never>;
  readonly items: readonly ListItem[];
}
export type RichTextAlignment = "left" | "center" | "right" | "justify";
interface AlignedBlockData {
  readonly align?: RichTextAlignment;
}
export type RichTextBlock =
  | { readonly type: "paragraph"; readonly data: AlignedBlockData & { readonly text: string } }
  | {
      readonly type: "header";
      readonly data: AlignedBlockData & { readonly text: string; readonly level: 1 | 2 | 3 | 4 };
    }
  | { readonly type: "delimiter"; readonly data: Record<string, never> }
  | {
      readonly type: "list";
      readonly data: AlignedBlockData & {
        readonly style: "ordered" | "unordered";
        readonly meta: { readonly start?: number };
        readonly items: readonly ListItem[];
      };
    };
export interface RichTextDocument {
  readonly blocks: readonly RichTextBlock[];
}
export interface RichTextResult {
  readonly json: RichTextDocument;
  readonly html: string;
  readonly text: string;
  readonly contractVersion: string;
  readonly diagnostics: readonly RichTextDiagnostic[];
}

type Node = DefaultTreeAdapterMap["node"];
type Element = DefaultTreeAdapterMap["element"];
const active = new Set([
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "svg",
  "math",
  "form",
  "input",
  "button",
  "textarea",
  "noscript",
  "template",
  "link",
  "meta",
  "base",
]);
const inlineTags: Readonly<Record<string, string>> = {
  strong: "strong",
  b: "strong",
  em: "em",
  i: "em",
  u: "u",
  s: "s",
  // Chromium and Firefox create strike for execCommand("strikeThrough").
  strike: "s",
  code: "code",
  a: "a",
  br: "br",
};
export const RICH_TEXT_INLINE_TAGS: readonly string[] = Object.freeze(Object.keys(inlineTags));

const blockTags = new Set([
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "ul",
  "ol",
  "hr",
  "div",
  "section",
  "article",
  "table",
  "tr",
  "td",
  "th",
  "blockquote",
  "figure",
  "figcaption",
  "pre",
]);
const escape = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const children = (node: Node): readonly Node[] => ("childNodes" in node ? node.childNodes : []);
const isElement = (node: Node): node is Element => "tagName" in node;
const bytes = (value: string) => new TextEncoder().encode(value).byteLength;
const warn = (diagnostics: RichTextDiagnostic[], code: RichTextDiagnostic["code"]) => {
  if (!diagnostics.some((item) => item.code === code)) {
    diagnostics.push({ code });
  }
};

function boundedTree(
  html: string,
  budget?: { nodes: number },
): DefaultTreeAdapterMap["documentFragment"] {
  if (bytes(html) > RICH_TEXT_LIMITS.bytes) {
    throw new RichTextError("RICH_TEXT_LIMIT_EXCEEDED");
  }
  const tree = parseFragment(html);
  const pending: { node: Node; depth: number }[] = [{ node: tree, depth: 0 }];
  let count = 0;
  while (pending.length) {
    const { node, depth } = pending.pop()!;
    if (++count > RICH_TEXT_LIMITS.nodes || depth > RICH_TEXT_LIMITS.depth) {
      throw new RichTextError("RICH_TEXT_LIMIT_EXCEEDED");
    }
    if (budget && ++budget.nodes > RICH_TEXT_LIMITS.nodes) {
      throw new RichTextError("RICH_TEXT_LIMIT_EXCEEDED");
    }
    for (const child of children(node)) {
      pending.push({ node: child, depth: depth + 1 });
    }
    if (isElement(node) && "content" in node) {
      pending.push({
        node: node.content as DefaultTreeAdapterMap["documentFragment"],
        depth: depth + 1,
      });
    }
  }
  return tree;
}

export function isSafeRichTextHref(href: string): boolean {
  // Control characters are what this check rejects.
  // oxlint-disable-next-line no-control-regex
  if (!href || /[\u0000-\u0020\u007f\\]/u.test(href)) {
    return false;
  }
  if ((href.startsWith("/") && !href.startsWith("//")) || href.startsWith("#")) {
    return true;
  }
  try {
    return ["http:", "https:", "mailto:", "tel:"].includes(new URL(href).protocol);
  } catch {
    return false;
  }
}

function inline(node: Node, diagnostics: RichTextDiagnostic[]): string {
  if (node.nodeName === "#text" && "value" in node) {
    return escape(node.value);
  }
  if (!isElement(node)) {
    return children(node)
      .map((child) => inline(child, diagnostics))
      .join("");
  }
  if (active.has(node.tagName)) {
    warn(diagnostics, "UNSAFE_CONTENT_REMOVED");
    return "";
  }
  if (node.attrs.some((attr) => attr.name !== "href" || node.tagName !== "a")) {
    warn(diagnostics, "ATTRIBUTES_REMOVED");
  }
  const content = children(node)
    .map((child) => inline(child, diagnostics))
    .join("");
  const tag = Object.hasOwn(inlineTags, node.tagName) ? inlineTags[node.tagName] : undefined;
  if (!tag) {
    warn(diagnostics, "UNSUPPORTED_STRUCTURE");
    if (node.tagName === "img") {
      return escape(node.attrs.find((attr) => attr.name === "alt")?.value ?? "");
    }
    return blockTags.has(node.tagName) ? `${content} ` : content;
  }
  if (tag === "br") {
    return "<br>";
  }
  if (tag === "a") {
    const href = node.attrs.find((attr) => attr.name === "href")?.value;
    if (!href || !isSafeRichTextHref(href)) {
      warn(diagnostics, "UNSAFE_URL_REMOVED");
      return content;
    }
    return `<a href="${escape(href)}">${content}</a>`;
  }
  return `<${tag}>${content}</${tag}>`;
}

function sanitizeInline(
  html: string,
  diagnostics: RichTextDiagnostic[],
  budget: { nodes: number },
): string {
  if (bytes(html) > RICH_TEXT_LIMITS.inlineBytes) {
    throw new RichTextError("RICH_TEXT_LIMIT_EXCEEDED");
  }
  return inline(boundedTree(html, budget), diagnostics);
}

function plain(html: string): string {
  const read = (node: Node): string => {
    if ("value" in node && node.nodeName === "#text") {
      return node.value;
    }
    if (isElement(node) && node.tagName === "br") {
      return "\n";
    }
    return children(node).map(read).join("");
  };
  return read(boundedTree(html));
}

function object(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new RichTextError("INVALID_RICH_TEXT");
  }
  return input as Record<string, unknown>;
}
function string(input: unknown): string {
  if (typeof input !== "string") {
    throw new RichTextError("INVALID_RICH_TEXT");
  }
  return input;
}

function alignment(input: unknown): AlignedBlockData {
  if (input === undefined || input === "left") {
    return {};
  }
  if (input !== "center" && input !== "right" && input !== "justify") {
    throw new RichTextError("INVALID_RICH_TEXT");
  }
  return { align: input };
}

function alignmentStyle(data: AlignedBlockData): string {
  return data.align ? ` style="text-align: ${data.align}"` : "";
}

/** Produces canonical blocks; IDs/timestamps from Editor.js are deliberately not semantic content. */
export function renderRichText(input: unknown): RichTextResult {
  const diagnostics: RichTextDiagnostic[] = [];
  const raw = object(input).blocks;
  if (!Array.isArray(raw)) {
    throw new RichTextError("INVALID_RICH_TEXT");
  }
  if (raw.length > RICH_TEXT_LIMITS.blocks) {
    throw new RichTextError("RICH_TEXT_LIMIT_EXCEEDED");
  }
  const budget = { nodes: raw.length };
  let totalBytes = 0;
  const checkedInline = (text: unknown) => {
    const source = string(text);
    totalBytes += bytes(source);
    if (totalBytes > RICH_TEXT_LIMITS.bytes) {
      throw new RichTextError("RICH_TEXT_LIMIT_EXCEEDED");
    }
    return sanitizeInline(source, diagnostics, budget);
  };
  const listItems = (items: unknown, depth = 0): readonly ListItem[] => {
    if (!Array.isArray(items)) {
      throw new RichTextError("INVALID_RICH_TEXT");
    }
    if (depth > RICH_TEXT_LIMITS.depth) {
      throw new RichTextError("RICH_TEXT_LIMIT_EXCEEDED");
    }
    return items.map((item) => {
      if (++budget.nodes > RICH_TEXT_LIMITS.nodes) {
        throw new RichTextError("RICH_TEXT_LIMIT_EXCEEDED");
      }
      const data = object(item);
      return {
        content: checkedInline(data.content),
        meta: {},
        items: listItems(data.items, depth + 1),
      };
    });
  };
  const blocks: RichTextBlock[] = raw.map((entry): RichTextBlock => {
    const block = object(entry);
    const data = object(block.data);
    switch (block.type) {
      case "paragraph":
        return {
          type: "paragraph",
          data: { text: checkedInline(data.text), ...alignment(data.align) },
        };
      case "header": {
        if (data.level !== 1 && data.level !== 2 && data.level !== 3 && data.level !== 4) {
          throw new RichTextError("INVALID_RICH_TEXT");
        }
        return {
          type: "header",
          data: { text: checkedInline(data.text), level: data.level, ...alignment(data.align) },
        };
      }
      case "delimiter":
        return { type: "delimiter", data: {} };
      case "list": {
        if (data.style !== "ordered" && data.style !== "unordered") {
          throw new RichTextError("INVALID_RICH_TEXT");
        }
        const start = data.meta === undefined ? undefined : object(data.meta).start;
        if (
          start !== undefined &&
          (typeof start !== "number" || !Number.isSafeInteger(start) || start < 1)
        ) {
          throw new RichTextError("INVALID_RICH_TEXT");
        }
        return {
          type: "list",
          data: {
            style: data.style,
            meta: typeof start === "number" && data.style === "ordered" ? { start } : {},
            items: listItems(data.items),
            ...alignment(data.align),
          },
        };
      }
      default:
        throw new RichTextError("INVALID_RICH_TEXT");
    }
  });
  const listHtml = (
    items: readonly ListItem[],
    tag: "ol" | "ul",
    start?: number,
    align?: RichTextAlignment,
  ): string =>
    `<${tag}${start === undefined ? "" : ` start="${start}"`}${alignmentStyle({ align })}>${items.map((item) => `<li>${item.content}${item.items.length ? listHtml(item.items, tag) : ""}</li>`).join("")}</${tag}>`;
  const listText = (items: readonly ListItem[], ordered: boolean, start = 1, depth = 0): string =>
    items
      .map(
        (item, index) =>
          `${"  ".repeat(depth)}${ordered ? `${start + index}.` : "-"} ${plain(item.content)}${item.items.length ? `\n${listText(item.items, ordered, 1, depth + 1)}` : ""}`,
      )
      .join("\n");
  const html: string[] = [];
  const text: string[] = [];
  for (const block of blocks) {
    switch (block.type) {
      case "paragraph":
        html.push(`<p${alignmentStyle(block.data)}>${block.data.text}</p>`);
        text.push(plain(block.data.text));
        break;
      case "header":
        html.push(
          `<h${block.data.level}${alignmentStyle(block.data)}>${block.data.text}</h${block.data.level}>`,
        );
        text.push(plain(block.data.text));
        break;
      case "delimiter":
        html.push("<hr>");
        text.push("---");
        break;
      case "list":
        html.push(
          listHtml(
            block.data.items,
            block.data.style === "ordered" ? "ol" : "ul",
            block.data.meta.start,
            block.data.align,
          ),
        );
        text.push(
          listText(block.data.items, block.data.style === "ordered", block.data.meta.start),
        );
        break;
    }
  }
  return {
    json: { blocks },
    html: html.join("\n"),
    text: text.join("\n\n"),
    contractVersion: RICH_TEXT_VERSION,
    diagnostics,
  };
}

export function importHtml(html: string): RichTextResult {
  const tree = boundedTree(html);
  const diagnostics: RichTextDiagnostic[] = [];
  const blocks: RichTextBlock[] = [];
  const importAlignment = (node: Element): AlignedBlockData => {
    let align: RichTextAlignment | undefined;
    const style = node.attrs.find((attr) => attr.name === "style")?.value ?? "";
    for (const declaration of style
      .split(";")
      .map((value) => value.trim())
      .filter(Boolean)) {
      const match = /^text-align\s*:\s*(left|center|right|justify)$/i.exec(declaration);
      if (match) {
        align = match[1].toLowerCase() as RichTextAlignment;
      } else {
        warn(diagnostics, "ATTRIBUTES_REMOVED");
      }
    }
    return alignment(align);
  };
  const push = (block: RichTextBlock) => {
    if (blocks.length >= RICH_TEXT_LIMITS.blocks) {
      throw new RichTextError("RICH_TEXT_LIMIT_EXCEEDED");
    }
    blocks.push(block);
  };
  const parseList = (node: Element, rootTag: string): readonly ListItem[] =>
    children(node).flatMap((child): ListItem[] => {
      if (!isElement(child) || child.tagName !== "li") {
        if (inline(child, diagnostics).trim()) {
          warn(diagnostics, "UNSUPPORTED_STRUCTURE");
        }
        return [];
      }
      const nested = children(child).filter(
        (item): item is Element => isElement(item) && ["ul", "ol"].includes(item.tagName),
      );
      if (nested.some((item) => item.tagName !== rootTag)) {
        warn(diagnostics, "UNSUPPORTED_STRUCTURE");
      }
      return [
        {
          content: children(child)
            .filter((item) => !nested.includes(item as Element))
            .map((item) => inline(item, diagnostics))
            .join(""),
          meta: {},
          items: nested.flatMap((item) => parseList(item, rootTag)),
        },
      ];
    });
  const visit = (nodes: readonly Node[]) => {
    let pending = "";
    const flush = () => {
      if (pending.trim()) {
        push({ type: "paragraph", data: { text: pending.trim() } });
      }
      pending = "";
    };
    for (const node of nodes) {
      if (!isElement(node) || Object.hasOwn(inlineTags, node.tagName) || active.has(node.tagName)) {
        pending += inline(node, diagnostics);
        continue;
      }
      flush();
      const canAlign = ["p", "h1", "h2", "h3", "h4", "ul", "ol"].includes(node.tagName);
      if (
        node.attrs.some(
          (attr) =>
            !(node.tagName === "ol" && attr.name === "start") &&
            !(canAlign && attr.name === "style"),
        )
      ) {
        warn(diagnostics, "ATTRIBUTES_REMOVED");
      }
      const aligned = canAlign ? importAlignment(node) : {};
      if (node.tagName === "hr") {
        push({ type: "delimiter", data: {} });
        continue;
      }
      if (node.tagName === "ul" || node.tagName === "ol") {
        const rawStart = node.attrs.find((attr) => attr.name === "start")?.value;
        const start = rawStart === undefined ? undefined : Number(rawStart);
        if (start !== undefined && (!Number.isSafeInteger(start) || start < 1)) {
          throw new RichTextError("INVALID_RICH_TEXT");
        }
        push({
          type: "list",
          data: {
            style: node.tagName === "ol" ? "ordered" : "unordered",
            meta: start === undefined ? {} : { start },
            items: parseList(node, node.tagName),
            ...aligned,
          },
        });
        continue;
      }
      if (node.tagName === "p" || ["h1", "h2", "h3", "h4"].includes(node.tagName)) {
        const content = children(node)
          .map((child) => inline(child, diagnostics))
          .join("");
        if (node.tagName === "p") {
          push({ type: "paragraph", data: { text: content, ...aligned } });
        } else {
          push({
            type: "header",
            data: { text: content, level: Number(node.tagName[1]) as 1 | 2 | 3 | 4, ...aligned },
          });
        }
        continue;
      }
      warn(diagnostics, "UNSUPPORTED_STRUCTURE");
      if (node.tagName === "img") {
        pending += inline(node, diagnostics);
      } else {
        visit(children(node));
      }
    }
    flush();
  };
  visit(children(tree));
  const result = renderRichText({ blocks });
  if (html.trim() && !result.text.trim()) {
    throw new RichTextError("UNREPRESENTABLE_CONTENT");
  }
  for (const item of result.diagnostics) {
    warn(diagnostics, item.code);
  }
  return { ...result, diagnostics };
}
