import { describe, expect, it, jest } from "@jest/globals";
import {
  ScheduledTaskRuns,
  scheduledTaskBucket,
  scheduledTaskWorkflowId,
} from "./ScheduledTaskRuns.js";

const HOUR = 3_600_000;

describe("scheduledTaskBucket", () => {
  it("returns the UTC start of the period", () => {
    expect(scheduledTaskBucket(Date.UTC(2026, 11, 8, 12, 35), HOUR)).toBe(
      "2026-12-08T12:00:00.000000Z",
    );
  });

  it("rejects a non-positive period", () => {
    expect(() => scheduledTaskBucket(0, 0)).toThrow("Invalid scheduled task period");
  });
});

describe("ScheduledTaskRuns.start", () => {
  const claimed = (attempt: number | null) => {
    const query = jest.fn(async (text: string, _values?: unknown[]) => ({
      rows: text.includes("RETURNING attempt") && attempt !== null ? [{ attempt }] : [],
    }));
    return { query, runs: new ScheduledTaskRuns({ query } as never) };
  };
  const options = { periodMs: HOUR, leaseMs: 60_000, now: Date.UTC(2026, 11, 8, 12, 35) };

  it("starts the claimed attempt under a deterministic workflow ID", async () => {
    const { runs } = claimed(2);
    const start = jest.fn(async (_run: unknown) => undefined);
    const run = await runs.start("media.gc", options, start);
    const slot = { task: "media.gc", scope: "global", bucket: "2026-12-08T12:00:00.000000Z" };
    expect(run).toEqual({ ...slot, attempt: 2, workflowId: scheduledTaskWorkflowId(slot, 2) });
    expect(start).toHaveBeenCalledWith(run);
  });

  it("does not start a bucket that is already claimed or done", async () => {
    const { runs } = claimed(null);
    const start = jest.fn(async () => undefined);
    expect(await runs.start("media.gc", options, start)).toBeNull();
    expect(start).not.toHaveBeenCalled();
  });

  it("SC-z0r7: schedulers that wake a few milliseconds apart address one job", async () => {
    const [first, second] = [claimed(1), claimed(1)];
    const start = async () => undefined;
    const run = await first.runs.start("media.gc", options, start);
    expect(
      await second.runs.start("media.gc", { ...options, now: options.now + 7 }, start),
    ).toEqual(run);
    // The storage gives this one job only to the scheduler that claims it first.
    const slot = ({ query }: typeof first) =>
      query.mock.calls.find(([text]) => text.includes("RETURNING attempt"))?.[1]?.slice(0, 3);
    expect(slot(second)).toEqual(slot(first));
    const late = jest.fn(start);
    expect(await claimed(null).runs.start("media.gc", options, late)).toBeNull();
    expect(late).not.toHaveBeenCalled();
  });

  it("releases the lease when the start is not confirmed", async () => {
    const { query, runs } = claimed(1);
    await expect(
      runs.start("media.gc", options, async () => {
        throw new Error("broker unavailable");
      }),
    ).rejects.toThrow("broker unavailable");
    const release = query.mock.calls.find(([text]) => text.includes("attempt = attempt - 1"));
    expect(release?.[1]).toEqual(["media.gc", "global", "2026-12-08T12:00:00.000000Z", 1]);
  });
});
