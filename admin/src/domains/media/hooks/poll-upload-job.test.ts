import { ApolloClient, ApolloLink, InMemoryCache, Observable } from "@apollo/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FileUploadFromUrlJobStatus as Status } from "@/graphql/types";
import { pollUploadJob } from "./poll-upload-job";

function setup() {
  const requests: ApolloLink.Operation[] = [];
  let respond: (status: Status | null) => void;
  let reject: () => void;
  const client = new ApolloClient({
    cache: new InMemoryCache(),
    link: new ApolloLink(
      (operation) =>
        new Observable((observer) => {
          requests.push(operation);
          respond = (status) => {
            const job = status && { id: operation.variables.id, status };
            observer.next({ data: { fileUploadFromUrlJob: job } });
            observer.complete();
          };
          reject = () => observer.error(new Error("offline"));
        }),
    ),
  });
  const update = vi.fn();
  const error = vi.fn();
  const start = () => pollUploadJob(client, "job", update, error);
  return {
    requests,
    start,
    update,
    error,
    get respond() {
      return respond;
    },
    reject: () => reject(),
  };
}

describe("URL upload progress", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reads the same job sequentially and stops after the final snapshot", async () => {
    const job = setup();
    job.start();
    await vi.advanceTimersByTimeAsync(5000);
    expect(job.requests).toHaveLength(1);
    expect(job.requests[0]).toMatchObject({
      operationName: "FileUploadFromUrlJob",
      variables: { id: "job" },
    });
    job.respond(Status.Running);
    await vi.advanceTimersByTimeAsync(999);
    expect(job.requests).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(job.requests).toHaveLength(2);
    expect(job.requests[1].getContext().fetchOptions.signal).not.toBe(
      job.requests[0].getContext().fetchOptions.signal,
    );
    job.respond(Status.Completed);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(job.requests).toHaveLength(2);
    expect(job.update).toHaveBeenLastCalledWith({ id: "job", status: Status.Completed });
    expect(job.error).not.toHaveBeenCalled();
  });

  it("SC-uij6 times out each read independently and ignores a late result after retry", async () => {
    const job = setup();
    job.start();
    await vi.advanceTimersByTimeAsync(10_000);
    job.respond(Status.Running);
    await vi.advanceTimersByTimeAsync(1_000);
    const stalled = job.requests[1].getContext().fetchOptions.signal;
    await vi.advanceTimersByTimeAsync(14_999);
    expect(job.error).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(stalled.aborted).toBe(true);
    expect(job.error).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(job.requests).toHaveLength(2);
    expect(job.update).toHaveBeenCalledTimes(1);

    const lateResponse = job.respond;
    job.start();
    expect(job.requests[2].variables).toEqual({ id: "job" });
    job.respond(Status.Completed);
    await vi.advanceTimersByTimeAsync(0);
    lateResponse(Status.Running);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(job.requests).toHaveLength(3);
    expect(job.update).toHaveBeenCalledTimes(2);
    expect(job.update).toHaveBeenLastCalledWith({ id: "job", status: Status.Completed });
    expect(job.error).toHaveBeenCalledTimes(1);
  });

  it.each(["missing", "offline"])(
    "allows a fresh read of the same job after %s",
    async (failure) => {
      const job = setup();
      job.start();
      if (failure === "missing") {
        job.respond(null);
      } else {
        job.reject();
      }
      await vi.advanceTimersByTimeAsync(5000);
      expect(job.error).toHaveBeenCalledTimes(1);
      expect(job.requests).toHaveLength(1);
      job.start();
      expect(job.requests[1].variables).toEqual({ id: "job" });
      job.respond(Status.Completed);
      await vi.advanceTimersByTimeAsync(5000);
      expect(job.requests).toHaveLength(2);
      expect(job.update).toHaveBeenCalledTimes(1);
    },
  );

  it("SC-uij3 a job that completed before the first read needs no second one", async () => {
    const job = setup();
    job.start();
    job.respond(Status.Completed);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(job.requests).toHaveLength(1);
    expect(job.update).toHaveBeenCalledTimes(1);
    expect(job.update).toHaveBeenCalledWith({ id: "job", status: Status.Completed });
    expect(job.error).not.toHaveBeenCalled();
  });

  it("aborts pending reads and ignores late responses", async () => {
    const job = setup();
    const stop = job.start();
    stop();
    expect(job.requests[0].getContext().fetchOptions.signal.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(30_000);
    job.respond(Status.Running);
    await vi.advanceTimersByTimeAsync(5000);
    expect(job.update).not.toHaveBeenCalled();
    expect(job.error).not.toHaveBeenCalled();
    expect(job.requests).toHaveLength(1);
  });

  it("clears the next poll on unmount", async () => {
    const job = setup();
    const stop = job.start();
    job.respond(Status.Running);
    await vi.advanceTimersByTimeAsync(0);
    expect(job.update).toHaveBeenCalledTimes(1);
    stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(job.requests).toHaveLength(1);
  });
});
