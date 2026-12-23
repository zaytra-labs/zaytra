import { describe, it, expect } from "vitest";
import { validateUploadUrls } from "../../../../../services/media/src/infrastructure/url-upload/validation";
import { parseMediaUrl } from "../modals/upload-media-modal/upload-media-modal.utils";

describe("URL image upload contract", () => {
  it("accepts 20 image URLs including signed extensionless URLs, rejects 0 and 21", () => {
    expect(
      validateUploadUrls(Array.from({ length: 20 }, (_, i) => `https://example.com/image?id=${i}`))
        .userErrors,
    ).toEqual([]);
    expect(validateUploadUrls([]).userErrors[0]?.code).toBe("LIMIT_EXCEEDED");
    expect(validateUploadUrls(Array(21).fill("https://example.com/a")).userErrors[0]?.code).toBe(
      "LIMIT_EXCEEDED",
    );
    expect(
      validateUploadUrls([
        "file:///image.png",
        "https://u:p@example.com/x",
        "https://example.com/x#hash",
      ]).userErrors,
    ).toHaveLength(3);
  });
  it("does not download extensionless images in the browser to validate them", async () => {
    const parsed = await parseMediaUrl("https://example.com/render?id=42");
    expect(parsed).toMatchObject({ type: "image", url: "https://example.com/render?id=42" });
    expect(await parseMediaUrl("javascript:alert(1).jpg")).toBeNull();
    expect(await parseMediaUrl("https://notyoutube.com/watch?v=dQw4w9WgXcQ")).toMatchObject({
      type: "image",
    });
  });
});
