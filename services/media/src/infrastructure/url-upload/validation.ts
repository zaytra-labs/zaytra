export function validateUploadUrls(urls: readonly string[]) {
  const userErrors: Array<{ code: string; message: string; field: string[] }> = [];
  if (urls.length < 1 || urls.length > 20) {
    return {
      urls: [],
      userErrors: [
        {
          code: "LIMIT_EXCEEDED",
          message: "Provide from 1 to 20 images",
          field: ["input", "urls"],
        },
      ],
    };
  }
  const normalized = urls.map((raw, index) => {
    try {
      const url = new URL(raw.trim());
      if (
        !["http:", "https:"].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.hash ||
        raw.length > 8192
      ) {
        throw new Error();
      }
      return url.href;
    } catch {
      userErrors.push({
        code: "INVALID_IMAGE_URL",
        message: "Invalid image URL",
        field: ["input", "urls", String(index)],
      });
      return raw;
    }
  });
  return { urls: normalized, userErrors };
}
