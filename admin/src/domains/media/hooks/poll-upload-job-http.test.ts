import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pageSession } from "@/domains/auth/client";
import { makeClient } from "@/graphql/apollo-client";
import { captureAdminError } from "@/observability/sentry";
import { pollUploadJob } from "./poll-upload-job";

vi.mock("@/observability/sentry", () => ({ captureAdminError: vi.fn() }));
vi.mock("@/runtime-config/client", () => ({
  getAdminRuntimeConfig: () => ({ graphql: { endpoint: "/graphql" } }),
}));

async function startPendingRead() {
  vi.useFakeTimers();
  const fetch = vi.fn((_url: string, { signal }: { signal: AbortSignal }) => {
    return new Promise<Response>((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  });
  vi.stubGlobal("fetch", fetch);
  const error = vi.fn();
  const stop = pollUploadJob(makeClient(), "job", vi.fn(), error);
  await vi.advanceTimersByTimeAsync(0);
  expect(fetch).toHaveBeenCalledTimes(1);
  return { stop, error, signal: fetch.mock.calls[0][1].signal };
}

describe("URL upload status over HTTP", () => {
  beforeEach(() => {
    vi.spyOn(pageSession, "authorize").mockResolvedValue({
      accessToken: "test-access",
      loginId: "test-login",
      expiresAt: Date.now() + 300000,
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("does not report intentional cancellation to the user or telemetry", async () => {
    const { stop, error, signal } = await startPendingRead();
    stop();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(signal.aborted).toBe(true);
    expect(error).not.toHaveBeenCalled();
    expect(captureAdminError).not.toHaveBeenCalled();
  });

  it("reports the timeout once even when the HTTP link rejects with AbortError", async () => {
    const { error, signal } = await startPendingRead();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(signal.aborted).toBe(true);
    expect(error).toHaveBeenCalledTimes(1);
    expect(captureAdminError).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ name: "TimeoutError" }),
      "graphql.transport",
    );
  });

  it("still reports transport failures when the caller did not cancel", async () => {
    const failure = new DOMException("Connection interrupted", "AbortError");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(failure));
    const failed = new Promise<void>((resolve) => {
      pollUploadJob(makeClient(), "job", vi.fn(), resolve);
    });
    await failed;
    expect(captureAdminError).toHaveBeenCalledExactlyOnceWith(failure, "graphql.transport");
  });
});
