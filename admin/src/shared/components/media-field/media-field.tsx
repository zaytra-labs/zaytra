"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Flex, Spin, Typography, Upload } from "antd";
import { createStyles } from "antd-style";
import {
  LuImage as ImageOutlined,
  LuLoaderCircle as LoadingOutlined,
  LuTrash2 as DeleteOutlined,
  LuUpload as UploadOutlined,
} from "react-icons/lu";
import { useIntl } from "react-intl";
import { ImageCropModal } from "@/ui-kit/image-crop";
import { useToast } from "zaytra/admin";

const useStyles = createStyles(({ token }) => ({
  avatarRow: {
    display: "flex",
    alignItems: "center",
    gap: token.marginLG,
  },
  avatarFrame: {
    width: 80,
    height: 80,
    flex: "0 0 80px",
    overflow: "hidden",
    border: `1px solid ${token.colorBorder}`,
    background: token.colorPrimaryBg,
    color: token.colorPrimary,
    fontSize: 28,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  circle: {
    borderRadius: "50%",
  },
  rounded: {
    borderRadius: token.borderRadiusLG,
  },
  image: {
    width: "100%",
    height: "100%",
    objectFit: "cover",
    display: "block",
  },
  hint: {
    color: token.colorTextSecondary,
    fontSize: token.fontSizeSM,
  },
  bannerPreview: {
    position: "relative",
    borderRadius: token.borderRadius,
    overflow: "hidden",
  },
  bannerImage: {
    width: "100%",
    height: 120,
    objectFit: "cover",
    display: "block",
  },
  bannerRemove: {
    position: "absolute",
    top: token.marginXS,
    right: token.marginXS,
  },
  dropArea: {
    padding: `${token.paddingLG}px ${token.padding}px`,
    border: `1px dashed ${token.colorBorder}`,
    borderRadius: token.borderRadiusLG,
    cursor: "pointer",
    textAlign: "center",
    transition: `all ${token.motionDurationMid} ease`,
    "&:hover": {
      borderColor: token.colorPrimary,
      background: token.colorPrimaryBg,
    },
  },
  dropAreaError: {
    borderColor: token.colorError,
  },
  dropAreaDisabled: {
    cursor: "not-allowed",
    opacity: 0.6,
  },
  dropIcon: {
    fontSize: 32,
    color: token.colorTextSecondary,
    marginBottom: token.marginXS,
  },
  bannerLoading: {
    height: 120,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    border: `1px solid ${token.colorBorder}`,
    borderRadius: token.borderRadius,
  },
}));

/** Minimal value shape: fits `ApiFile` and `{ id, url }` from the avatar mutation */
export interface IMediaFieldValue {
  id?: string;
  url: string;
}

interface IMediaFieldBaseProps<TValue extends IMediaFieldValue> {
  value: TValue | null;
  onChange: (value: TValue | null) => void;
  /**
   * `avatar`: 80px preview and buttons next to it (avatar, logo);
   * `banner`: full-width upload area and 120px preview (OG image).
   */
  variant?: "avatar" | "banner";
  /** Avatar preview shape */
  shape?: "circle" | "rounded";
  /** Upload button label while there is no value */
  uploadLabel: string;
  /** Replace button label; defaults to the shared key `admin.core.mediaField.change` */
  changeLabel?: string;
  /** Hint: formats, recommended size */
  hint?: ReactNode;
  /** Preview `alt` text */
  alt?: string;
  /** Placeholder icon without a value (avatar) */
  placeholderIcon?: ReactNode;
  /** Allow removing the value (`false` for a required image) */
  clearable?: boolean;
  /** Upload in progress: block the modal's submit based on this flag */
  onUploadingChange?: (uploading: boolean) => void;
  disabled?: boolean;
  /** Status from `RhfField` */
  status?: "error";
  /**
   * Base testid: `<id>-preview`, `<id>-remove-button`, `<id>-upload-area`
   * (in avatar mode a `<id>-upload-button` button is used instead of the area).
   */
  testId?: string;
}

interface IMediaFieldUploadProps<TValue extends IMediaFieldValue> {
  /**
   * Uploads the selected (and cropped) file. Throw a business error as an `Error` with text:
   * the field shows it as a toast and keeps the previous value.
   */
  upload: (file: File) => Promise<TValue>;
  onPick?: never;
  /** Offer cropping before upload (yes by default) */
  crop?: boolean;
  /** Crop aspect ratio; 1 for an avatar */
  aspect?: number;
  /** Crop dialog title */
  cropTitle: string;
  accept?: string;
  /** File name after cropping, without the extension */
  fileName?: string;
}

interface IMediaFieldPickProps<TValue extends IMediaFieldValue> {
  /**
   * External image picker (for example, the media library modal): the field opens it on click
   * and receives the result via `select`; the field does no cropping or uploading.
   */
  onPick: (select: (value: TValue) => void) => void;
  upload?: never;
  crop?: never;
  aspect?: never;
  cropTitle?: never;
  accept?: never;
  fileName?: never;
}

export type IMediaFieldProps<TValue extends IMediaFieldValue = IMediaFieldValue> =
  IMediaFieldBaseProps<TValue> & (IMediaFieldUploadProps<TValue> | IMediaFieldPickProps<TValue>);

const DEFAULT_ACCEPT = "image/png,image/jpeg,image/jpg,image/webp";

/**
 * A "single image" field: preview, upload with cropping, replacement, removal, and the
 * `uploading` state exposed outward. The single block for avatar, logo and OG image.
 */
export function MediaField<TValue extends IMediaFieldValue = IMediaFieldValue>(
  props: IMediaFieldProps<TValue>,
) {
  const {
    value,
    onChange,
    variant = "avatar",
    shape = "circle",
    uploadLabel,
    changeLabel,
    hint,
    alt = "",
    placeholderIcon,
    clearable = true,
    onUploadingChange,
    disabled = false,
    status,
    testId,
  } = props;
  const intl = useIntl();
  const toast = useToast();
  const { styles, cx } = useStyles();
  const [uploading, setUploading] = useState(false);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const pendingNameRef = useRef("image");
  const mountedRef = useRef(true);
  const onUploadingChangeRef = useRef(onUploadingChange);
  onUploadingChangeRef.current = onUploadingChange;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      // Unmounting mid-upload must not leave submit blocked
      onUploadingChangeRef.current?.(false);
    };
  }, []);

  const updateUploading = useCallback((next: boolean) => {
    if (mountedRef.current) {
      setUploading(next);
    }
    onUploadingChangeRef.current?.(next);
  }, []);

  const busy = uploading || disabled;
  const upload = props.upload;
  const crop = props.crop ?? true;
  const fileName = props.fileName;

  const runUpload = useCallback(
    async (file: File) => {
      if (!upload) {
        return;
      }
      updateUploading(true);
      try {
        onChange(await upload(file));
      } catch (error) {
        toast.userErrors(
          [{ message: error instanceof Error ? error.message : "" }],
          "admin.core.mediaField.uploadFailed",
        );
      } finally {
        updateUploading(false);
      }
    },
    [onChange, toast, updateUploading, upload],
  );

  const handleBeforeUpload = useCallback(
    (file: File) => {
      if (!crop) {
        void runUpload(file);
        return false;
      }
      pendingNameRef.current = fileName ?? (file.name.replace(/\.[^.]+$/, "") || "image");
      const reader = new FileReader();
      reader.addEventListener("load", () => setCropSrc(reader.result as string));
      reader.readAsDataURL(file);
      return false;
    },
    [crop, fileName, runUpload],
  );

  const handleApplyCrop = useCallback(
    async (croppedUrl: string) => {
      setCropSrc(null);
      const blob = await (await fetch(croppedUrl)).blob();
      await runUpload(new File([blob], `${pendingNameRef.current}.jpg`, { type: "image/jpeg" }));
    },
    [runUpload],
  );

  const onPick = props.onPick;
  const handlePick = useCallback(() => {
    if (!busy) {
      onPick?.((picked) => onChange(picked));
    }
  }, [busy, onChange, onPick]);

  /** Wraps the trigger: file selection (upload mode) or invoking the external picker (pick mode) */
  const withTrigger = (trigger: ReactNode) =>
    onPick ? (
      trigger
    ) : (
      <Upload
        accept={props.accept ?? DEFAULT_ACCEPT}
        showUploadList={false}
        beforeUpload={handleBeforeUpload}
        disabled={busy}
      >
        {trigger}
      </Upload>
    );

  const cropModal =
    !onPick && crop ? (
      <ImageCropModal
        open={cropSrc !== null}
        imageSrc={cropSrc ?? ""}
        title={props.cropTitle ?? ""}
        aspect={props.aspect}
        circularCrop={variant === "avatar" && shape === "circle"}
        previewBorderRadius={variant === "avatar" && shape === "rounded" ? 8 : undefined}
        onApply={(url) => void handleApplyCrop(url)}
        onClose={() => setCropSrc(null)}
      />
    ) : null;

  const removeLabel = intl.formatMessage({ id: "admin.core.mediaField.remove" });

  if (variant === "banner") {
    if (uploading) {
      return (
        <div
          className={styles.bannerLoading}
          data-testid={testId ? `${testId}-uploading` : undefined}
        >
          <Spin indicator={<LoadingOutlined />} />
        </div>
      );
    }
    if (value) {
      return (
        <div
          className={styles.bannerPreview}
          data-testid={testId ? `${testId}-preview` : undefined}
        >
          <img src={value.url} alt={alt} className={styles.bannerImage} />
          {clearable ? (
            <Button
              type="primary"
              danger
              size="small"
              icon={<DeleteOutlined />}
              aria-label={removeLabel}
              className={styles.bannerRemove}
              disabled={disabled}
              onClick={() => onChange(null)}
              data-testid={testId ? `${testId}-remove-button` : undefined}
            />
          ) : null}
        </div>
      );
    }
    return (
      <>
        {withTrigger(
          <div
            className={cx(
              styles.dropArea,
              status === "error" && styles.dropAreaError,
              disabled && styles.dropAreaDisabled,
            )}
            onClick={onPick ? handlePick : undefined}
            onKeyDown={
              onPick
                ? (event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      handlePick();
                    }
                  }
                : undefined
            }
            role="button"
            tabIndex={0}
            aria-disabled={disabled}
            data-testid={testId ? `${testId}-upload-area` : undefined}
          >
            <Flex align="center" justify="center" vertical>
              <UploadOutlined className={styles.dropIcon} />
              <Typography.Text strong type="secondary">
                {uploadLabel}
              </Typography.Text>
              {hint ? <Typography.Text type="secondary">{hint}</Typography.Text> : null}
            </Flex>
          </div>,
        )}
        {cropModal}
      </>
    );
  }

  const frameClass = cx(styles.avatarFrame, shape === "circle" ? styles.circle : styles.rounded);

  return (
    <div className={styles.avatarRow}>
      <div className={frameClass}>
        {uploading ? (
          <Spin indicator={<LoadingOutlined />} />
        ) : value ? (
          <img
            src={value.url}
            alt={alt}
            className={styles.image}
            data-testid={testId ? `${testId}-preview` : undefined}
          />
        ) : (
          (placeholderIcon ?? <ImageOutlined />)
        )}
      </div>
      <Flex vertical gap={8}>
        <Flex gap={8}>
          {withTrigger(
            <Button
              icon={<UploadOutlined />}
              size="small"
              disabled={busy}
              onClick={onPick ? handlePick : undefined}
              data-testid={testId ? `${testId}-upload-button` : undefined}
            >
              {value
                ? (changeLabel ?? intl.formatMessage({ id: "admin.core.mediaField.change" }))
                : uploadLabel}
            </Button>,
          )}
          {value && clearable ? (
            <Button
              size="small"
              danger
              icon={<DeleteOutlined />}
              disabled={busy}
              onClick={() => onChange(null)}
              data-testid={testId ? `${testId}-remove-button` : undefined}
            >
              {removeLabel}
            </Button>
          ) : null}
        </Flex>
        {hint ? <Typography.Text className={styles.hint}>{hint}</Typography.Text> : null}
      </Flex>
      {cropModal}
    </div>
  );
}
