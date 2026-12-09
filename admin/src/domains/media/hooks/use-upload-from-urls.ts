"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useApolloClient, useMutation } from "@apollo/client/react";
import { useIntl } from "react-intl";
import type {
  ApiFileUploadFromUrlItem,
  ApiFileUploadFromUrlJob,
  ApiFileUploadFromUrlInput,
} from "@/graphql/types";
import { FileUploadFromUrlItemStatus, FileUploadFromUrlJobStatus } from "@/graphql/types";
import { FILE_UPLOAD_FROM_URL_MUTATION } from "../graphql/mutations";
import { FILE_UPLOAD_FROM_URL_JOB_ACTIVITY_SUBSCRIPTION } from "../graphql/subscriptions";
import type {
  UploadFromUrlData,
  UploadFromUrlVariables,
  UploadFromUrlActivityData,
} from "../graphql/url-upload-operation-types";

export function useUploadFromUrls() {
  const client = useApolloClient();
  const intl = useIntl();
  const [mutate] = useMutation<UploadFromUrlData, UploadFromUrlVariables>(
    FILE_UPLOAD_FROM_URL_MUTATION,
  );
  const [job, setJob] = useState<ApiFileUploadFromUrlJob | null>(null);
  const [items, setItems] = useState<Record<string, ApiFileUploadFromUrlItem>>({});
  const [error, setError] = useState<string | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const pendingRequest = useRef<ApiFileUploadFromUrlInput | null>(null);
  const currentJob = useRef<ApiFileUploadFromUrlJob | null>(null);
  const subscription = useRef<{ unsubscribe(): void } | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      subscription.current?.unsubscribe();
    };
  }, []);
  const apply = useCallback((next: ApiFileUploadFromUrlJob) => {
    if (!mounted.current) {
      return;
    }
    setError(null);
    currentJob.current = next;
    setJob(next);
    setItems((previous) => ({
      ...previous,
      ...Object.fromEntries(next.items.map((item) => [item.sourceUrl, item])),
    }));
  }, []);
  const observe = useCallback(
    (id: string) => {
      subscription.current?.unsubscribe();
      setError(null);
      let completed = false;
      const failure = () => {
        if (mounted.current) {
          setError(intl.formatMessage({ id: "admin.media.urlUpload.connectionError" }));
        }
      };
      subscription.current = client
        .subscribe<UploadFromUrlActivityData>({
          query: FILE_UPLOAD_FROM_URL_JOB_ACTIVITY_SUBSCRIPTION,
          variables: { id },
          fetchPolicy: "no-cache",
        })
        .subscribe({
          next: (result) => {
            const next = result.data?.fileUploadFromUrlJobActivity;
            if (result.error || !next) {
              failure();
              return;
            }
            completed = next.status === FileUploadFromUrlJobStatus.Completed;
            apply(next);
            if (completed) {
              subscription.current?.unsubscribe();
            }
          },
          error: failure,
          complete: () => {
            if (!completed) {
              failure();
            }
          },
        });
      if (completed) {
        subscription.current.unsubscribe();
      }
    },
    [apply, client, intl],
  );
  const submit = useCallback(
    async (input: ApiFileUploadFromUrlInput) => {
      pendingRequest.current = input;
      setRequesting(true);
      setUncertain(true);
      setError(null);
      try {
        const result = await mutate({ variables: { input } });
        if (!mounted.current) {
          return;
        }
        const payload = result.data?.mediaMutation.fileUploadFromUrl;
        if (payload?.userErrors.length) {
          pendingRequest.current = null;
          setUncertain(false);
          setError(payload.userErrors.map((e) => e.message).join("; "));
          return;
        }
        if (!payload?.job) {
          throw new Error("Missing job");
        }
        pendingRequest.current = null;
        setUncertain(false);
        apply(payload.job);
        if (payload.job.status !== FileUploadFromUrlJobStatus.Completed) {
          observe(payload.job.id);
        }
      } catch {
        if (mounted.current) {
          setError(intl.formatMessage({ id: "admin.media.urlUpload.connectionError" }));
        }
      } finally {
        if (mounted.current) {
          setRequesting(false);
        }
      }
    },
    [apply, intl, mutate, observe],
  );
  const start = useCallback(
    async (urls: string[]) => {
      if (
        pendingRequest.current ||
        (currentJob.current && currentJob.current.status !== FileUploadFromUrlJobStatus.Completed)
      ) {
        return;
      }
      subscription.current?.unsubscribe();
      currentJob.current = null;
      setJob(null);
      setItems((previous) => ({
        ...previous,
        ...Object.fromEntries(
          urls.map((sourceUrl, position) => [
            sourceUrl,
            {
              sourceUrl,
              position,
              status: FileUploadFromUrlItemStatus.Queued,
              file: null,
              userErrors: [],
            },
          ]),
        ),
      }));
      await submit({ requestKey: crypto.randomUUID(), urls });
    },
    [submit],
  );
  const resume = useCallback(() => {
    if (requesting) {
      return;
    }
    if (pendingRequest.current) {
      void submit(pendingRequest.current);
    } else if (currentJob.current) {
      observe(currentJob.current.id);
    }
  }, [observe, requesting, submit]);
  return {
    job,
    items,
    error,
    requesting,
    start,
    resume,
    recoverable: uncertain || Boolean(job && job.status !== FileUploadFromUrlJobStatus.Completed),
    inProgress:
      uncertain ||
      requesting ||
      Boolean(job && job.status !== FileUploadFromUrlJobStatus.Completed),
  };
}
