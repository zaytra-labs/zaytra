import { describe, expect, it } from "@jest/globals";
import { importHtml, renderRichText, RICH_TEXT_LIMITS } from "./index.js";

describe("shared rich text contract", () => {
  it("SC-rtx9: H1 survives JSON and HTML round trips", () => {
    const result = renderRichText({
      blocks: [{ type: "header", data: { text: "Heading", level: 1, align: "center" } }],
    });
    expect(result.html).toBe('<h1 style="text-align: center">Heading</h1>');
    expect(importHtml(result.html).json).toEqual(result.json);
  });
  it.each(["left", "center", "right", "justify"])(
    "SC-rtx6: alignment %s survives JSON and HTML round trips",
    (align) => {
      const result = renderRichText({
        blocks: [
          { type: "paragraph", data: { text: "Paragraph", align } },
          { type: "header", data: { text: "Heading", level: 2, align } },
          {
            type: "list",
            data: { style: "unordered", items: [{ content: "Item", meta: {}, items: [] }], align },
          },
        ],
      });
      const imported = importHtml(result.html);
      expect(imported.json).toEqual(result.json);
      expect(imported.html).toBe(result.html);
      expect(imported.text).toBe(result.text);
      expect(imported.diagnostics).toEqual([]);
      if (align === "left") {
        expect(result.html).not.toContain("text-align");
      } else {
        expect(result.html.match(new RegExp(`text-align: ${align}`, "g"))).toHaveLength(3);
      }
    },
  );

  it("SC-rtx7: invalid alignment is rejected and unrelated CSS is removed", () => {
    expect(() =>
      renderRichText({
        blocks: [{ type: "paragraph", data: { text: "Text", align: "center; color: red" } }],
      }),
    ).toThrow("INVALID_RICH_TEXT");
    const result = importHtml(
      '<p style="text-align: right; background: url(https://example.test)">Text</p>',
    );
    expect(result.html).toBe('<p style="text-align: right">Text</p>');
    expect(result.diagnostics).toContainEqual({ code: "ATTRIBUTES_REMOVED" });
  });

  it("SC-rtx1: HTML → Editor.js → render preserves supported content", () => {
    const imported = importHtml(
      '<h2>Linen</h2><p>Soft <b>fabric</b> &amp; <a href="https://example.test/care?a=1&amp;b=2">care</a>.</p><ol start="3"><li>Washing</li><li>Drying<ul><li>In the shade</li></ul></li></ol><hr>',
    );
    const rendered = renderRichText(imported.json);
    expect(rendered.html).toBe(imported.html);
    expect(rendered.text).toBe(imported.text);
    expect(rendered.html).toContain("<strong>fabric</strong>");
    expect(rendered.html).toContain('<ol start="3">');
    expect(rendered.text).toContain("3. Washing");
    expect(rendered.text).toContain("In the shade");
    expect(imported.diagnostics).toContainEqual({ code: "UNSUPPORTED_STRUCTURE" });
  });

  it("SC-rtx1: editor strike markup is stored as canonical s", () => {
    const rendered = renderRichText({
      blocks: [{ type: "paragraph", data: { text: "Old <strike>price</strike>" } }],
    });
    expect(rendered.html).toBe("<p>Old <s>price</s></p>");
    expect(rendered.diagnostics).toEqual([]);
  });

  it("SC-rtx2: removes active subtrees, handlers and encoded javascript URLs", () => {
    const result = importHtml(
      '<p onclick="secret()">Text <a href="java&#x73;cript:alert(1)">link</a><img src="x" onerror="secret()" alt="Caption"></p><script>secret()</script><svg><script>secret()</script></svg>',
    );
    expect(result.html).not.toMatch(/script|onclick|onerror|secret|<img|<svg/);
    expect(result.text).toContain("Text linkCaption");
    expect(result.diagnostics).toContainEqual({ code: "UNSAFE_URL_REMOVED" });
    expect(result.diagnostics).toContainEqual({ code: "UNSAFE_CONTENT_REMOVED" });
    expect(JSON.stringify(result.diagnostics)).not.toContain("secret");
  });

  it.each([
    "javascript:alert(1)",
    "data:text/html,evil",
    "//example.test",
    "https:\\evil.test",
    "java\tscript:alert(1)",
  ])("SC-rtx2: rejects unsafe href %s", (href) => {
    const result = renderRichText({
      blocks: [{ type: "paragraph", data: { text: `<a href="${href}">link</a>` } }],
    });
    expect(result.html).toBe("<p>link</p>");
  });

  it("SC-rtx3: retains table text and reports lost structure", () => {
    const result = importHtml(
      "<table><tr><th>Size</th><th>Length</th></tr><tr><td>M</td><td>60 cm</td></tr></table>",
    );
    expect(result.text).toContain("Size");
    expect(result.text).toContain("60 cm");
    expect(result.diagnostics).toContainEqual({ code: "UNSUPPORTED_STRUCTURE" });
    expect(result.html).not.toContain("<table");
  });

  it("SC-rtx3: blocks an image-only field without meaningful alternative text", () => {
    expect(() => importHtml('<img src="https://example.test/a.jpg">')).toThrow(
      "UNREPRESENTABLE_CONTENT",
    );
  });

  it("SC-rtx4: excessive nesting and bytes reject the whole field", () => {
    expect(() =>
      importHtml(
        "<div>".repeat(RICH_TEXT_LIMITS.depth + 1) +
          "text" +
          "</div>".repeat(RICH_TEXT_LIMITS.depth + 1),
      ),
    ).toThrow("RICH_TEXT_LIMIT_EXCEEDED");
    expect(() => importHtml("x".repeat(RICH_TEXT_LIMITS.bytes + 1))).toThrow(
      "RICH_TEXT_LIMIT_EXCEEDED",
    );
    expect(() =>
      renderRichText({
        blocks: Array.from({ length: RICH_TEXT_LIMITS.blocks + 1 }, () => ({
          type: "delimiter",
          data: {},
        })),
      }),
    ).toThrow("RICH_TEXT_LIMIT_EXCEEDED");
  });

  it("SC-rtx1: unknown blocks and header levels are not accepted", () => {
    expect(() => renderRichText({ blocks: [{ type: "embed", data: {} }] })).toThrow(
      "INVALID_RICH_TEXT",
    );
    expect(() =>
      renderRichText({ blocks: [{ type: "header", data: { level: 5, text: "Title" } }] }),
    ).toThrow("INVALID_RICH_TEXT");
  });
});
