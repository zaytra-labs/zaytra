import type { ApolloClient } from "@apollo/client";
import { type ApiFileUploadFromUrlJob, FileUploadFromUrlJobStatus } from "@/graphql/types";
import { FILE_UPLOAD_FROM_URL_JOB_QUERY } from "../graphql/queries";
import type { UploadFromUrlJobData } from "../graphql/url-upload-operation-types";

const POLL_INTERVAL_MS = 1_000;
const READ_TIMEOUT_MS = 15_000;

export function pollUploadJob(
  client: ApolloClient,
  id: string,
  onUpdate: (job: ApiFileUploadFromUrlJob) => void,
  onError: () => void,
): () => void {
  let active: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function poll() {
    const controller = new AbortController();
    const { signal } = controller;
    active = controller;
    // Report the timeout even if the request is still waiting for token refresh.
    timer = setTimeout(() => {
      controller.abort(new DOMException("Upload status request timed out", "TimeoutError"));
      onError();
    }, READ_TIMEOUT_MS);
    try {
      const result = await client.query<UploadFromUrlJobData>({
        query: FILE_UPLOAD_FROM_URL_JOB_QUERY,
        variables: { id },
        fetchPolicy: "no-cache",
        context: { fetchOptions: { signal }, queryDeduplication: false },
      });
      if (signal.aborted) {
        return;
      }
      const job = result.data?.fileUploadFromUrlJob;
      if (result.error || !job) {
        onError();
        return;
      }
      onUpdate(job);
      if (job.status === FileUploadFromUrlJobStatus.Completed || signal.aborted) {
        return;
      }
    } catch {
      if (!signal.aborted) {
        onError();
      }
      return;
    } finally {
      clearTimeout(timer);
      active = undefined;
    }
    timer = setTimeout(poll, POLL_INTERVAL_MS);
  }

  void poll();
  return () => {
    clearTimeout(timer);
    active?.abort();
  };
}
