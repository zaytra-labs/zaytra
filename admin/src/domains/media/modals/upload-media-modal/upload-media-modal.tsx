"use client";

import { useState, useCallback, useRef } from "react";
import { Input, Button, Tabs, Progress, Typography, Alert, Spin, Tag } from "antd";
import { InfoNote } from "zaytra/admin";
import { Section } from "zaytra/admin";
import { useToast } from "zaytra/admin";
import {
  LuCloudUpload as CloudUploadOutlined,
  LuLink as LinkOutlined,
  LuTrash2 as DeleteOutlined,
  LuCirclePlay as PlayCircleOutlined,
  LuFolderOpen as FolderOpenOutlined,
} from "react-icons/lu";
import { ModalFrame, useModalStackContext } from "@/layouts/modals";
import { useStyles } from "./upload-media-modal.styles";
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

type UploadMediaTab = "library" | "upload" | "url";

// ============================================
// Component
// ============================================

export const UploadMediaModal = () => {
  const adminIntl = useIntl();
  const { styles, cx } = useStyles();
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
  const isLibraryTab = activeTab === "library";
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
  const urlProgressPercent = urlMedia.length
    ? Math.round(((readyFiles.length + failedMediaCount) / urlMedia.length) * 100)
    : 0;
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

  // Render preview item
  const renderPreviewItem = (media: UploadedMedia) => {
    const thumbnailUrl = media.thumbnailUrl || media.url;
    const item = urlUpload.items[media.url];
    const status =
      media.type === "youtube"
        ? externalFiles[media.url]
          ? "SUCCEEDED"
          : externalErrors[media.url]
            ? "FAILED"
            : "QUEUED"
        : (item?.status ?? "QUEUED");
    const error =
      media.type === "youtube"
        ? externalErrors[media.url]
        : item?.userErrors.map((error) => `${error.message} (${error.code})`).join("; ");

    return (
      <div
        key={media.id}
        className={styles.urlResult}
        data-testid="url-upload-item"
        data-status={status}
      >
        <div className={styles.previewItem}>
          {media.type === "youtube" ? (
            <div className={styles.previewVideo}>
              {media.thumbnailUrl ? (
                <img src={media.thumbnailUrl} alt={media.name} className={styles.previewImage} />
              ) : (
                <PlayCircleOutlined style={{ fontSize: 32 }} />
              )}
            </div>
          ) : media.type === "video" ? (
            <div className={styles.previewVideo}>
              <PlayCircleOutlined style={{ fontSize: 32 }} />
            </div>
          ) : (
            <img src={thumbnailUrl} alt={media.name} className={styles.previewImage} />
          )}
          <button
            className={styles.previewRemove}
            disabled={urlBusy}
            onClick={() => handleRemoveMedia(media.id)}
            type="button"
            aria-label={adminIntl.formatMessage({ id: "admin.media.uploadMediaModal.remove" })}
          >
            <DeleteOutlined style={{ fontSize: 12 }} />
          </button>
        </div>
        {error && <Typography.Text type="danger">{error}</Typography.Text>}
      </div>
    );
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
          <Typography.Text type="secondary">
            {adminIntl.formatMessage(
              { id: "admin.core.entityPickerModal.selectedCount" },
              {
                count:
                  typedPayload?.maxFiles !== undefined || selectionMode === "single"
                    ? `${selectedIds.length}/${maxFiles}`
                    : selectedIds.length,
              },
            )}
          </Typography.Text>
        ) : null
      }
      dirty={urlMedia.length > 0}
      saving={isLoading || uploading || (urlUpload.inProgress && !urlUpload.error)}
      submit={submit}
    >
      <>
        <Section
          flush
          className={cx(isLibraryTab && styles.fillSection)}
          bodyClassName={cx(isLibraryTab && styles.fillSectionBody)}
        >
          {/* Tabs */}
          <Tabs
            type="card"
            size="small"
            activeKey={activeTab}
            onChange={(key) => {
              if (!urlBusy) {
                setActiveTab(key as UploadMediaTab);
              }
            }}
            className={styles.tabsContainer}
            items={[
              ...(showLibrary
                ? [
                    {
                      key: "library",
                      icon: <FolderOpenOutlined />,
                      label: (
                        <span data-testid="upload-media-library-tab">
                          <FormattedMessage id="admin.media.uploadMediaModal.library" />
                        </span>
                      ),
                    },
                  ]
                : []),
              {
                key: "upload",
                icon: <CloudUploadOutlined />,
                label: (
                  <span data-testid="upload-media-upload-tab">
                    <FormattedMessage id="admin.media.uploadMediaModal.uploadFiles" />
                  </span>
                ),
              },
              {
                key: "url",
                icon: <LinkOutlined />,
                label: (
                  <span data-testid="upload-media-url-tab">
                    <FormattedMessage id="admin.media.uploadMediaModal.addFromUrl" />
                  </span>
                ),
              },
            ]}
          />

          <div className={cx(styles.tabContent, isLibraryTab && styles.tabContentFill)}>
            {/* Library Tab Content */}
            {isLibraryTab && (
              <MediaLibraryTab
                accept={accept}
                selectionMode={selectionMode}
                excludeIds={excludeIds}
                selectedIds={selectedIds}
                onSelectedIdsChange={setSelectedIds}
                filesCache={filesCache}
              />
            )}

            {/* Upload Tab Content */}
            {activeTab === "upload" && (
              <div className={styles.draggerWrapper} data-testid="upload-media-file-dragger">
                <MediaUploadDragger
                  multiple={maxFiles > 1}
                  accept={accept}
                  beforeUpload={handleBeforeUpload}
                  showUploadList={false}
                  icon={<CloudUploadOutlined />}
                  title={
                    <FormattedMessage id="admin.media.uploadMediaModal.dragAndDropFilesHere" />
                  }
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
            )}

            {/* URL Tab Content */}
            {activeTab === "url" && (
              <div className={styles.urlSection}>
                <div className={styles.urlInputWrapper}>
                  <Input.TextArea
                    className={styles.urlInput}
                    autoSize={{ minRows: 2, maxRows: 6 }}
                    disabled={urlBusy}
                    aria-label={adminIntl.formatMessage({ id: "admin.media.urlUpload.inputLabel" })}
                    placeholder={adminIntl.formatMessage({
                      id: "admin.media.urlUpload.inputLabel",
                    })}
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                  />
                  <Button
                    className={styles.urlButton}
                    type="primary"
                    onClick={handleAddUrl}
                    loading={isLoading}
                    disabled={urlBusy || !urlInput.trim()}
                  >
                    <FormattedMessage id="admin.media.uploadMediaModal.add" />
                  </Button>
                </div>
                <p className={styles.urlHint}>
                  <FormattedMessage id="admin.media.urlUpload.hint" />
                </p>
              </div>
            )}
          </div>
        </Section>

        {/* Preview Section (URL media only - file uploads happen immediately) */}
        {activeTab === "url" && urlMedia.length > 0 && (
          <Section
            testId="url-upload-section"
            bodyClassName={styles.previewSectionBody}
            title={
              <FormattedMessage
                id="admin.media.uploadMediaModal.addedUrls"
                values={{ count: urlMedia.length, max: maxFiles }}
              />
            }
            extra={
              <Tag
                color={
                  urlStatus === "SUCCEEDED"
                    ? "success"
                    : urlStatus === "FAILED"
                      ? "error"
                      : urlStatus === "PROCESSING"
                        ? "processing"
                        : "default"
                }
                aria-live="polite"
                data-testid="url-upload-status"
                data-status={urlStatus}
                icon={urlBusy && <Spin size="small" className="anticon" />}
              >
                <span>
                  <FormattedMessage id={`admin.media.urlUpload.status.${urlStatus}`} />{" "}
                  {urlProgressPercent}%
                </span>
              </Tag>
            }
            actions={
              pendingMedia.length > 0 ? (
                <Button
                  type="primary"
                  icon={<CloudUploadOutlined />}
                  onClick={() => void handleUploadUrls()}
                  loading={urlBusy}
                  disabled={urlBusy || (Boolean(urlUpload.error) && urlUpload.recoverable)}
                  data-testid="url-upload-start"
                >
                  <FormattedMessage id="admin.media.uploadMediaModal.uploadFiles" />
                </Button>
              ) : undefined
            }
          >
            <div className={styles.previewGrid}>{urlMedia.map(renderPreviewItem)}</div>
            {urlUpload.error && (
              <Alert
                type="error"
                title={urlUpload.error}
                action={
                  urlUpload.recoverable ? (
                    <Button onClick={urlUpload.resume} loading={urlUpload.requesting}>
                      <FormattedMessage id="admin.media.urlUpload.reconnect" />
                    </Button>
                  ) : undefined
                }
              />
            )}
            {!urlBusy &&
              pendingMedia.some(
                (media) =>
                  urlUpload.items[media.url]?.status === "FAILED" || externalErrors[media.url],
              ) && (
                <Button onClick={() => void handleUploadUrls()} data-testid="url-upload-retry">
                  <FormattedMessage id="admin.media.urlUpload.retryFailed" />
                </Button>
              )}
            {!urlBusy && pendingMedia.length > 0 && readyFiles.length > 0 && (
              <Button onClick={() => void confirmReadyFiles()}>
                <FormattedMessage
                  id="admin.media.urlUpload.useReady"
                  values={{ count: readyFiles.length }}
                />
              </Button>
            )}
          </Section>
        )}

        {/* Upload Progress */}
        {uploading && <Progress percent={progress} status="active" />}

        {!isLibraryTab && (
          <InfoNote>
            <FormattedMessage id="admin.media.uploadMediaModal.firstImageWillBeSetAsTheFeaturedMediaDr" />
          </InfoNote>
        )}
      </>
    </ModalFrame>
  );
};
