import type { OutputData } from "@editorjs/editorjs";
import { renderRichText } from "@zaytra/rich-text";

export interface RenderedContent {
  plain: string;
  html: string;
  json: OutputData | null;
}

/** All representations are derived from the same validated document. */
export function renderContent(data: OutputData | null): RenderedContent {
  if (!data?.blocks?.length) {
    return { plain: "", html: "", json: null };
  }
  const rendered = renderRichText(data);
  return {
    plain: rendered.text,
    html: rendered.html,
    json: { blocks: rendered.json.blocks.map((block) => ({ ...block })) },
  };
}

export function renderToHtml(data: OutputData | null): string {
  return renderContent(data).html;
}

export function renderToPlainText(data: OutputData | null): string {
  return renderContent(data).plain;
}
