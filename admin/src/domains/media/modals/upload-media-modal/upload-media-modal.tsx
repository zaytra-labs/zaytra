/**
 * @e2eScope Files
 * @e2e UI-flup — Upload several files and reject an invalid link
 * @e2e UI-upfl — Explain files that are too large, too many or empty and upload the others
 * @e2e UI-upvl — Refuse unsupported links and ask before the list is lost
 * @e2e UI-upur — Fetch images by link and repeat the failed ones
 * @e2e UI-upyt — Add a YouTube link as an external file with a player
 */
"use client";

import { useState, useCallback, useRef } from "react";
import {
  Alert,
  AlertAction,
  AlertTitle,
  Badge,
  Button,
  DataTable,
  Label,
  Progress,
  SegmentedControl,
  Text,
  Textarea,
  useToast,
  type BadgeVariant,
} from "zaytra/admin";
import {
  LuCloudUpload as CloudUploadOutlined,
  LuLink as LinkOutlined,
  LuTrash2 as DeleteOutlined,
  LuPlus as PlusOutlined,
  LuTriangleAlert as WarningOutlined,
  LuFolderOpen as FolderOpenOutlined,
} from "react-icons/lu";
import { ModalFrame, useModalStackContext } from "@/layouts/modals";
import { MediaUploadDragger, MediaUploadDraggerBrowseLink } from "./media-upload-dragger";
import { MediaLibraryTab } from "./media-library-tab";
import { parseMediaUrl } from "./upload-media-modal.utils";
import { useUploadFromUrls } from "@/domains/media/hooks/use-upload-from-urls";
import { useUploadFiles } from "@/domains/media/hooks";
import type { IUploadMediaModalPayload } from "@/domains/media/modals";
import { FileProvider, type ApiFile } from "@/graphql/types";
import { useIntl, FormattedMessage } from "react-intl";

// ============================================
// Types
// ============================================

export interface UploadedMedia {
  id: string;
  url: string;
  name: string;
  type: "image" | "video" | "youtube";
  thumbnailUrl?: string;
  videoId?: string;
  file?: File;
}

type UrlStatus = "QUEUED" | "PROCESSING" | "SUCCEEDED" | "FAILED";

const URL_STATUS_VARIANTS = {
  QUEUED: "outline",
  PROCESSING: "outline",
  SUCCEEDED: "secondary",
  FAILED: "error",
} as const satisfies Record<UrlStatus, BadgeVariant>;

type UploadMediaTab = "library" | "upload" | "url";

// ============================================
// Component
// ============================================

export const UploadMediaModal = () => {
  const adminIntl = useIntl();
  const toast = useToast();
  const { payload, forcePop } = useModalStackContext();
  const typedPayload = payload as IUploadMediaModalPayload;
  const { uploadFiles, createExternal, loading: uploading, progress } = useUploadFiles();

  // Props from payload with defaults
  const showLibrary = typedPayload?.showLibrary ?? true;
  const accept = typedPayload?.accept ?? "image/*,video/*";
  const maxSize = typedPayload?.maxSize ?? 10;
  const selectionMode = typedPayload?.selectionMode ?? "multi";
  const maxFiles = selectionMode === "single" ? 1 : Math.min(20, typedPayload?.maxFiles ?? 20);
  const excludeIds = typedPayload?.excludeIds ?? [];
  const onConfirmCallback = typedPayload?.onConfirm;

  const [activeTab, setActiveTab] = useState<UploadMediaTab>(showLibrary ? "library" : "upload");
  const [urlInput, setUrlInput] = useState("");
  const [urlMedia, setUrlMedia] = useState<UploadedMedia[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const urlUpload = useUploadFromUrls();
  const [externalFiles, setExternalFiles] = useState<Record<string, ApiFile>>({});
  const [externalErrors, setExternalErrors] = useState<Record<string, string>>({});
  const urlBusy = isLoading || urlUpload.inProgress;
  const readyFiles = urlMedia.flatMap((media) => {
    const file =
      media.type === "youtube" ? externalFiles[media.url] : urlUpload.items[media.url]?.file;
    return file ? [file] : [];
  });
  const pendingMedia = urlMedia.filter((media) =>
    media.type === "youtube" ? !externalFiles[media.url] : !urlUpload.items[media.url]?.file,
  );
  const failedMediaCount = pendingMedia.filter((media) =>
    media.type === "youtube"
      ? Boolean(externalErrors[media.url])
      : urlUpload.items[media.url]?.status === "FAILED",
  ).length;
  const urlStatus = urlBusy
    ? "PROCESSING"
    : urlUpload.error || failedMediaCount > 0
      ? "FAILED"
      : pendingMedia.length > 0
        ? "QUEUED"
        : "SUCCEEDED";

  const confirmReadyFiles = async () => {
    if (urlBusy || !readyFiles.length) {
      return;
    }
    setIsLoading(true);
    try {
      await onConfirmCallback?.([...new Map(readyFiles.map((file) => [file.id, file])).values()]);
      forcePop();
    } catch {
      toast.error("admin.media.uploadMediaModal.failedToUploadMedia");
    } finally {
      setIsLoading(false);
    }
  };

  // Library selection
  const [selectedIds, setSelectedIds] = useState<string[]>(typedPayload?.initialSelection ?? []);
  const filesCache = useRef(new Map<string, ApiFile>());

  const handleConfirmSelection = useCallback(async () => {
    const selectedFiles = selectedIds
      .map((id) => filesCache.current.get(id))
      .filter((file): file is ApiFile => Boolean(file));
    await onConfirmCallback?.(selectedFiles);
    forcePop();
  }, [forcePop, onConfirmCallback, selectedIds]);

  // Handle file upload - process all files once when last file is reached
  const handleBeforeUpload = useCallback(
    async (file: File, fileList: File[]) => {
      // Process all files only once (when we hit the last file)
      if (file === fileList[fileList.length - 1]) {
        if (fileList.length > maxFiles) {
          toast.warning(
            adminIntl.formatMessage(
              { id: "admin.media.uploadMediaModal.onlyFirstFilesWillBeUploaded" },
              { count: maxFiles },
            ),
          );
        }
        // Validate size
        const validFiles: File[] = [];
        for (const f of fileList.slice(0, maxFiles)) {
          if (f.size / 1024 / 1024 > maxSize) {
            toast.error(
              adminIntl.formatMessage(
                { id: "admin.media.uploadMediaModal.fileExceedsSizeLimit" },
                { name: f.name, size: maxSize },
              ),
            );
            continue;
          }
          validFiles.push(f);
        }

        if (validFiles.length === 0) {
          return false;
        }

        // Upload immediately
        setIsLoading(true);
        try {
          const { files: uploadedFiles, userErrors } = await uploadFiles(validFiles);

          toast.userErrors(userErrors, "admin.media.uploadMediaModal.uploadFailed");

          if (uploadedFiles.length > 0) {
            await onConfirmCallback?.(uploadedFiles);
            toast.success(
              adminIntl.formatMessage(
                { id: "admin.media.uploadMediaModal.uploadedFiles" },
                { count: uploadedFiles.length },
              ),
            );
            forcePop();
          }
        } catch {
          toast.error("admin.media.uploadMediaModal.uploadFailed");
        } finally {
          setIsLoading(false);
        }
      }
      return false;
    },
    [adminIntl, forcePop, maxFiles, maxSize, onConfirmCallback, toast, uploadFiles],
  );

  // Handle URL add
  const handleAddUrl = useCallback(async () => {
    if (!urlInput.trim() || urlBusy) {
      return;
    }
    const inputs = urlInput
      .split(/\r?\n/)
      .map((url) => url.trim())
      .filter(Boolean);
    setIsLoading(true);
    try {
      const parsed = await Promise.all(inputs.map(parseMediaUrl));
      if (
        parsed.some(
          (media) =>
            !media ||
            media.type === "video" ||
            (media.type === "youtube" && !accept.includes("video")),
        )
      ) {
        toast.error("admin.media.uploadMediaModal.invalidUrlPleaseEnterAValidImageOrYoutub");
        return;
      }
      const unique = new Map(urlMedia.map((media) => [media.url, media]));
      for (const media of parsed) {
        if (media && !unique.has(media.url)) {
          unique.set(media.url, { ...media, id: crypto.randomUUID() });
        }
      }
      if (unique.size > maxFiles) {
        toast.warning(
          adminIntl.formatMessage(
            { id: "admin.media.uploadMediaModal.maximumFilesAllowed" },
            { count: maxFiles },
          ),
        );
        return;
      }
      setUrlMedia([...unique.values()]);
      setUrlInput("");
    } catch {
      toast.error("admin.media.uploadMediaModal.failedToProcessUrl");
    } finally {
      setIsLoading(false);
    }
  }, [accept, adminIntl, maxFiles, toast, urlBusy, urlInput, urlMedia]);

  // Handle remove URL media
  const handleRemoveMedia = useCallback((id: string) => {
    setUrlMedia((prev) => prev.filter((m) => m.id !== id));
  }, []);

  const handleUploadUrls = async () => {
    if (urlBusy || !pendingMedia.length) {
      return;
    }
    setIsLoading(true);
    try {
      for (const media of pendingMedia.filter((media) => media.type === "youtube")) {
        const result = await createExternal({
          provider: FileProvider.Youtube,
          externalId: media.videoId!,
          url: media.url,
          thumbnailUrl: media.thumbnailUrl,
          originalName: media.name,
        });
        if (result.file) {
          setExternalFiles((previous) => ({ ...previous, [media.url]: result.file! }));
        } else {
          setExternalErrors((previous) => ({
            ...previous,
            [media.url]: result.userErrors.map((error) => error.message).join("; "),
          }));
        }
      }
      const images = pendingMedia.filter((media) => media.type === "image");
      if (images.length) {
        await urlUpload.start(images.map((media) => media.url));
      }
    } finally {
      setIsLoading(false);
    }
  };

  const mediaState = (media: UploadedMedia): { status: UrlStatus; error?: string } => {
    if (media.type === "youtube") {
      const error = externalErrors[media.url];
      return {
        status: externalFiles[media.url] ? "SUCCEEDED" : error ? "FAILED" : "QUEUED",
        error,
      };
    }
    const item = urlUpload.items[media.url];
    return {
      status: item?.status ?? "QUEUED",
      error: item?.userErrors.map((error) => `${error.message} (${error.code})`).join("; "),
    };
  };

  // Files from disk are uploaded immediately on selection: the button is needed only for the media library and links
  const submit =
    activeTab === "library"
      ? {
          kind: "confirm" as const,
          onClick: () => void handleConfirmSelection(),
          disabled: selectedIds.length === 0 || selectedIds.length > maxFiles,
        }
      : activeTab === "url" && readyFiles.length > 0 && pendingMedia.length === 0
        ? {
            kind: "save" as const,
            onClick: () => void confirmReadyFiles(),
            disabled: urlBusy,
          }
        : null;

  return (
    <ModalFrame
      title={adminIntl.formatMessage({
        id: showLibrary
          ? "admin.media.uploadMediaModal.selectMedia"
          : "admin.media.uploadMediaModal.uploadMedia",
      })}
      headerExtra={
        activeTab === "library" && selectedIds.length > 0 ? (
          <Text tone="secondary">
            {adminIntl.formatMessage(
              { id: "admin.core.entityPickerModal.selectedCount" },
              {
                count:
                  typedPayload?.maxFiles !== undefined || selectionMode === "single"
                    ? `${selectedIds.length}/${maxFiles}`
                    : selectedIds.length,
              },
            )}
          </Text>
        ) : null
      }
      dirty={urlMedia.length > 0}
      saving={isLoading || uploading || (urlUpload.inProgress && !urlUpload.error)}
      submit={submit}
    >
      <SegmentedControl<UploadMediaTab>
        className="self-start"
        value={activeTab}
        disabled={urlBusy}
        onChange={setActiveTab}
        aria-label={adminIntl.formatMessage({ id: "admin.media.uploadMediaModal.source" })}
        options={[
          ...(showLibrary
            ? [
                {
                  value: "library" as const,
                  icon: <FolderOpenOutlined />,
                  label: adminIntl.formatMessage({ id: "admin.media.uploadMediaModal.library" }),
                  "data-testid": "upload-media-library-tab",
                },
              ]
            : []),
          {
            value: "upload",
            icon: <CloudUploadOutlined />,
            label: adminIntl.formatMessage({ id: "admin.media.uploadMediaModal.uploadFiles" }),
            "data-testid": "upload-media-upload-tab",
          },
          {
            value: "url",
            icon: <LinkOutlined />,
            label: adminIntl.formatMessage({ id: "admin.media.uploadMediaModal.addFromUrl" }),
            "data-testid": "upload-media-url-tab",
          },
        ]}
      />
      {activeTab === "library" ? (
        <MediaLibraryTab
          accept={accept}
          selectionMode={selectionMode}
          excludeIds={excludeIds}
          selectedIds={selectedIds}
          onSelectedIdsChange={setSelectedIds}
          filesCache={filesCache}
        />
      ) : activeTab === "upload" ? (
        <>
          <div data-testid="upload-media-file-dragger">
            <MediaUploadDragger
              multiple={maxFiles > 1}
              accept={accept}
              onFiles={(files) => {
                const last = files[files.length - 1];
                if (last) {
                  void handleBeforeUpload(last, files);
                }
              }}
              icon={<CloudUploadOutlined />}
              title={<FormattedMessage id="admin.media.uploadMediaModal.dragAndDropFilesHere" />}
              hint={
                <>
                  <FormattedMessage id="admin.media.uploadMediaModal.or" />{" "}
                  <MediaUploadDraggerBrowseLink>
                    <FormattedMessage id="admin.media.uploadMediaModal.browse" />
                  </MediaUploadDraggerBrowseLink>{" "}
                  <FormattedMessage id="admin.media.uploadMediaModal.toChooseFiles" />
                </>
              }
            />
          </div>
          {uploading && <Progress value={progress} />}
          <Text tone="secondary">
            <FormattedMessage id="admin.media.uploadMediaModal.firstImageWillBeSetAsTheFeaturedMediaDr" />
          </Text>
        </>
      ) : (
        <>
          <div className="flex flex-col items-start gap-2">
            <Label htmlFor="upload-media-urls">
              <FormattedMessage id="admin.media.urlUpload.inputLabel" />
            </Label>
            <Textarea
              id="upload-media-urls"
              className="min-h-24 font-mono text-xs"
              disabled={urlBusy}
              value={urlInput}
              onChange={(event) => setUrlInput(event.target.value)}
            />
            <Text tone="secondary">
              <FormattedMessage id="admin.media.urlUpload.hint" />
            </Text>
            <Button
              variant="outline"
              type="button"
              onClick={() => void handleAddUrl()}
              disabled={urlBusy || !urlInput.trim()}
            >
              <PlusOutlined aria-hidden />
              <FormattedMessage id="admin.media.uploadMediaModal.add" />
            </Button>
          </div>
          {urlMedia.length > 0 && (
            <div className="flex flex-col gap-3" data-testid="url-upload-section">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Text
                  strong
                  aria-live="polite"
                  data-testid="url-upload-status"
                  data-status={urlStatus}
                >
                  <FormattedMessage
                    id="admin.media.urlUpload.progress"
                    values={{
                      completed: readyFiles.length + failedMediaCount,
                      total: urlMedia.length,
                    }}
                  />
                </Text>
                <div className="flex flex-wrap gap-2">
                  {!urlBusy && pendingMedia.length > 0 && readyFiles.length > 0 && (
                    <Button
                      variant="outline"
                      type="button"
                      onClick={() => void confirmReadyFiles()}
                    >
                      <FormattedMessage
                        id="admin.media.urlUpload.useReady"
                        values={{ count: readyFiles.length }}
                      />
                    </Button>
                  )}
                  {pendingMedia.length > 0 && (
                    <Button
                      type="button"
                      onClick={() => void handleUploadUrls()}
                      loading={urlBusy}
                      disabled={Boolean(urlUpload.error) && urlUpload.recoverable}
                      data-testid={failedMediaCount > 0 ? "url-upload-retry" : "url-upload-start"}
                    >
                      {failedMediaCount > 0 ? (
                        <FormattedMessage id="admin.media.urlUpload.retryFailed" />
                      ) : (
                        <>
                          {urlBusy ? null : <CloudUploadOutlined aria-hidden />}
                          <FormattedMessage id="admin.media.uploadMediaModal.uploadFiles" />
                        </>
                      )}
                    </Button>
                  )}
                </div>
              </div>
              <DataTable
                rows={urlMedia}
                rowKey={(media) => media.id}
                columns={[
                  {
                    key: "url",
                    label: <FormattedMessage id="admin.media.urlUpload.url" />,
                    className: "whitespace-normal",
                    render: (media) => {
                      const { error } = mediaState(media);
                      return (
                        <div className="flex flex-col gap-1">
                          <span className="font-mono text-xs break-all">{media.url}</span>
                          {error ? <Text tone="danger">{error}</Text> : null}
                        </div>
                      );
                    },
                  },
                  {
                    key: "status",
                    label: <FormattedMessage id="admin.media.urlUpload.statusLabel" />,
                    className: "w-32",
                    render: (media) => {
                      const { status } = mediaState(media);
                      return (
                        <Badge variant={URL_STATUS_VARIANTS[status]}>
                          <FormattedMessage id={`admin.media.urlUpload.status.${status}`} />
                        </Badge>
                      );
                    },
                  },
                  {
                    key: "remove",
                    label: <FormattedMessage id="admin.media.uploadMediaModal.remove" />,
                    hideLabel: true,
                    align: "end",
                    className: "w-12",
                    render: (media) => (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        type="button"
                        disabled={urlBusy}
                        onClick={() => handleRemoveMedia(media.id)}
                        aria-label={adminIntl.formatMessage({
                          id: "admin.media.uploadMediaModal.remove",
                        })}
                      >
                        <DeleteOutlined aria-hidden />
                      </Button>
                    ),
                  },
                ]}
              />
              {urlUpload.error && (
                <Alert variant="destructive">
                  <WarningOutlined aria-hidden />
                  <AlertTitle>{urlUpload.error}</AlertTitle>
                  {urlUpload.recoverable ? (
                    <AlertAction>
                      <Button
                        variant="outline"
                        size="sm"
                        type="button"
                        onClick={urlUpload.resume}
                        loading={urlUpload.requesting}
                      >
                        <FormattedMessage id="admin.media.urlUpload.reconnect" />
                      </Button>
                    </AlertAction>
                  ) : null}
                </Alert>
              )}
            </div>
          )}
        </>
      )}
    </ModalFrame>
  );
};
