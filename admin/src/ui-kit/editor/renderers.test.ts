import { describe, expect, it } from "vitest";
import { importHtml } from "@zaytra/rich-text";
import { renderContent } from "./renderers";

describe("shared rich text renderer", () => {
  it("preserves imported formatting, nested lists and links on repeated saves", () => {
    const imported = importHtml(
      "<h2>Heading</h2><p><strong>Bold</strong> <em>italic</em> <u>underlined</u> " +
        '<s>removed</s> <code>code</code><br><a href="/media?q=a&amp;b=c">Link</a></p>' +
        '<ol start="3"><li>First<ol><li>Nested</li></ol></li><li>Second</li></ol><hr>',
    );
    const saved = renderContent({ blocks: imported.json.blocks.map((block) => ({ ...block })) });
    expect(saved.html).toBe(imported.html);
    expect(saved.plain).toBe(imported.text);
    expect(renderContent(saved.json)).toEqual(saved);
  });

  it("returns cleaned JSON as well as HTML and text", () => {
    const result = renderContent({
      blocks: [
        {
          type: "paragraph",
          data: {
            text: '<script>alert(1)</script><b onclick="alert(1)">Safe</b><a href="javascript:alert(1)">link</a>',
          },
        },
      ],
    });
    expect(result.html).toBe("<p><strong>Safe</strong>link</p>");
    expect(result.plain).toBe("Safelink");
    expect(result.json?.blocks[0]?.data.text).toBe("<strong>Safe</strong>link");
  });

  it("represents clearing the editor as null", () => {
    expect(renderContent({ blocks: [] })).toEqual({ plain: "", html: "", json: null });
  });

  it("rejects unsupported blocks instead of dropping their content", () => {
    expect(() =>
      renderContent({ blocks: [{ type: "image", data: { url: "/image.png" } }] }),
    ).toThrow("INVALID_RICH_TEXT");
  });
});
