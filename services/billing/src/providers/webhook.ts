import type { IncomingHttpHeaders } from "node:http";

export function signatureHeader(headers: IncomingHttpHeaders, name: string) {
  const value = headers[name];
  if (typeof value !== "string") {
    throw Error("Missing " + name);
  }
  return value;
}
