import type { StreamReservation } from "../../repositories/ManagedUpload.js";

/** Claim space before retaining any bytes. Breaking the iterator also closes Node streams. */
export async function readManagedBytes(
  source: AsyncIterable<Uint8Array | string>,
  declaredLength: number | undefined,
  cap: number,
  oversize: () => never,
  reservation?: StreamReservation,
) {
  const max = Math.min(cap, reservation?.max ?? Infinity);
  if (declaredLength != null) {
    if (!Number.isSafeInteger(declaredLength) || declaredLength < 0 || declaredLength > max) {
      oversize();
    }
    if (declaredLength) {
      await reservation?.accept(declaredLength, true);
    }
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of source) {
    let bytes: Buffer;
    if (typeof chunk === "string") {
      bytes = Buffer.from(chunk);
    } else if (Buffer.isBuffer(chunk)) {
      bytes = chunk;
    } else {
      bytes = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    }
    size += bytes.length;
    if (size > max) {
      oversize();
    }
    await reservation?.accept(size);
    chunks.push(bytes);
  }
  if ("truncated" in source && source.truncated === true) {
    oversize();
  }
  return Buffer.concat(chunks, size);
}
