import Paragraph from "@editorjs/paragraph";
import Header from "@editorjs/header";
import List from "@editorjs/list";
import type { SanitizerConfig } from "@editorjs/editorjs";
import {
  isSafeRichTextHref,
  RICH_TEXT_INLINE_TAGS,
  type RichTextAlignment,
} from "@zaytra/rich-text";

// Keep the editor's own sanitation from stripping supported imported formatting.
const inline: SanitizerConfig = Object.fromEntries(RICH_TEXT_INLINE_TAGS.map((tag) => [tag, {}]));
inline.a = (element) =>
  isSafeRichTextHref(element.getAttribute("href") ?? "") ? { href: true } : false;

export class ContractParagraph extends Paragraph {
  private alignment: RichTextAlignment;

  constructor(options: ConstructorParameters<typeof Paragraph>[0]) {
    super(options);
    this.alignment = options.data.align ?? "left";
  }

  render() {
    const element = super.render();
    element.style.textAlign = this.alignment;
    return element;
  }

  save(element: HTMLElement) {
    return { ...super.save(element), align: this.alignment };
  }

  static get sanitize(): { text: {}; align: boolean } {
    return { text: inline, align: false };
  }
}

export class ContractHeader extends Header {
  private alignment: RichTextAlignment;

  constructor(options: ConstructorParameters<typeof Header>[0]) {
    super(options);
    this.alignment = options.data.align ?? "left";
  }

  render() {
    const element = super.render();
    element.style.textAlign = this.alignment;
    return element;
  }

  save(element: HTMLElement) {
    return { ...super.save(element), align: this.alignment };
  }

  static get sanitize(): { text: {}; level: boolean; align: boolean } {
    return { text: inline, level: false, align: false };
  }
}

const toolbox = Array.isArray(List.toolbox) ? List.toolbox : [List.toolbox];
const checklistIcon = toolbox.find((entry) => entry.data?.style === "checklist")?.icon;

export class ContractList extends List {
  private alignment: RichTextAlignment;

  constructor(options: ConstructorParameters<typeof List>[0]) {
    super(options);
    this.alignment = "align" in options.data ? (options.data.align as RichTextAlignment) : "left";
  }

  render() {
    const element = super.render();
    element.style.textAlign = this.alignment;
    return element;
  }

  save() {
    return { ...super.save(), align: this.alignment };
  }

  static get sanitize(): SanitizerConfig {
    // Editor.js recursively applies this allowlist to the nested item strings.
    return { items: inline as unknown as {}, style: false, meta: false, align: false };
  }

  static get toolbox() {
    return toolbox.filter((entry) => entry.data?.style !== "checklist");
  }

  renderSettings() {
    return super
      .renderSettings()
      .filter((entry) => !("icon" in entry && checklistIcon && entry.icon === checklistIcon));
  }
}
