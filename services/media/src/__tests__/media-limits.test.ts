import { describe, expect, it, jest } from "@jest/globals";
import { readManagedBytes } from "../infrastructure/media/readManagedBytes.js";
import { REMOTE_IMAGE_MAX_BYTES } from "../infrastructure/media/remoteImageFetch.js";
import { defaultFileCeiling, MiB } from "../limits.js";
import { fileCeiling, generatedGrant, tooLarge } from "../repositories/StorageCapacity.js";

describe("Media upload admission", () => {
  it("SC-m4ub aborts the unknown-length body on the first over-limit chunk", async () => {
    let closed = false;
    async function* body() {
      try {
        yield Buffer.alloc(3);
        yield Buffer.alloc(2);
        throw Error("Read past the project bound");
      } finally {
        closed = true;
      }
    }
    const accept = jest.fn(async (_size: number) => {});
    await expect(
      readManagedBytes(body(), undefined, defaultFileCeiling, tooLarge, { max: 4, accept }),
    ).rejects.toMatchObject({ code: "FILE_TOO_LARGE" });
    expect(closed).toBe(true);
    expect(accept.mock.calls).toEqual([[3]]);
  });

  it("SC-m4ub SC-m4ur enforces declared, decoded and actual length independently", async () => {
    const read = jest.fn();
    async function* body() {
      read();
      yield Buffer.alloc(2);
      yield Buffer.alloc(3);
    }
    const accept = jest.fn(async (_size: number, _declared?: boolean) => {});
    const remote = (declared: number | undefined, max = 4) =>
      readManagedBytes(
        body(),
        declared,
        REMOTE_IMAGE_MAX_BYTES,
        () => {
          throw Error("REMOTE_IMAGE_TOO_LARGE");
        },
        { max, accept },
      );
    expect(REMOTE_IMAGE_MAX_BYTES).toBe(25 * MiB);
    await expect(remote(26 * MiB, defaultFileCeiling)).rejects.toThrow("REMOTE_IMAGE_TOO_LARGE");
    await expect(remote(5)).rejects.toThrow("REMOTE_IMAGE_TOO_LARGE");
    expect(read).not.toHaveBeenCalled();
    await expect(remote(2)).rejects.toThrow("REMOTE_IMAGE_TOO_LARGE");
    expect(accept.mock.calls).toEqual([[2, true], [2]]);
    await expect(remote(undefined)).rejects.toThrow("REMOTE_IMAGE_TOO_LARGE");
    expect(await remote(5, 5)).toHaveLength(5);
    expect(accept.mock.calls.slice(-3)).toEqual([[5, true], [2], [5]]);
  });

  it("SC-u4qa distinguishes a truncated multipart stream from an exact fit", async () => {
    async function* body() {
      yield Buffer.alloc(4);
    }
    await expect(readManagedBytes(body(), undefined, 4, tooLarge)).resolves.toHaveLength(4);
    const truncated = Object.assign(body(), { truncated: true });
    await expect(readManagedBytes(truncated, undefined, 4, tooLarge)).rejects.toMatchObject({
      code: "FILE_TOO_LARGE",
    });
  });

  it("SC-m4ug never raises the generated cap past a verified grant or deployment setting", () => {
    expect(fileCeiling({})).toBe(50 * MiB);
    expect(generatedGrant(undefined)).toBe(16 * MiB);
    expect(generatedGrant(20 * MiB)).toBe(20 * MiB);
    expect(generatedGrant(21 * MiB)).toBe(16 * MiB);
    expect(fileCeiling({ "media.maxFileBytes": 12 * MiB })).toBe(12 * MiB);
    expect(() => fileCeiling({ "media.maxFileBytes": 0 })).toThrow();
    expect(() => fileCeiling({ "media.maxFileBytes": 3.5 })).toThrow();
  });
});
