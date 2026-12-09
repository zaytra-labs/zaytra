import { describe, it, expect, vi, afterEach } from "vitest";
import { validateUploadUrls } from "../../../../../services/media/src/infrastructure/url-upload/validation";
import { UrlUploadActivity } from "../../../../../services/media/src/infrastructure/url-upload/UrlUploadActivity";
import { parseMediaUrl } from "../modals/upload-media-modal/upload-media-modal.utils";

afterEach(() => vi.useRealTimers());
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
  it("emits an initial pulse, wakes on a revision, shares observation and cleans up", async () => {
    vi.useFakeTimers();
    let revision = "0";
    const reference = { organizationId: "org", projectId: "project", jobId: "job" };
    const execute = vi.fn(async () => ({
      rows: [{ organization_id: "org", project_id: "project", id: "job", revision }],
    }));
    const hub = new UrlUploadActivity({ execute } as never);
    const first = await hub.subscribe(reference);
    const second = await hub.subscribe(reference);
    expect(execute).toHaveBeenCalledTimes(1);
    expect((await first.next()).done).toBe(false);
    await second.next();
    let received = false;
    const next = first.next().then((value) => {
      received = true;
      return value;
    });
    await vi.advanceTimersByTimeAsync(250);
    expect(received).toBe(false);
    revision = "1";
    await vi.advanceTimersByTimeAsync(250);
    expect((await next).done).toBe(false);
    await first.return?.();
    const last = second.next();
    expect((await last).done).toBe(false);
    const waiting = second.next();
    await hub.close();
    expect((await waiting).done).toBe(true);
    const calls = execute.mock.calls.length;
    await vi.advanceTimersByTimeAsync(1000);
    expect(execute).toHaveBeenCalledTimes(calls);
  });
});
