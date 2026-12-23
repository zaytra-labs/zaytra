"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  LuImage as ImageOutlined,
  LuLoaderCircle as LoadingOutlined,
  LuTrash2 as DeleteOutlined,
  LuCloudUpload as UploadOutlined,
} from "react-icons/lu";
import { useIntl } from "react-intl";
import { ImageCropModal } from "@/ui-kit/image-crop";
import { useToast, Button, Text, cn } from "zaytra/admin";

const styles = {
  avatarRow: "flex items-center gap-4",
  avatarFrame:
    "size-16 flex-none overflow-hidden border border-border bg-muted text-muted-foreground text-2xl flex items-center justify-center",
  circle: "rounded-full",
  rounded: "rounded-lg",
  image: "w-full h-full object-cover block",
  hint: "text-muted-foreground text-xs",
  bannerPreview: "relative rounded-md overflow-hidden",
  bannerImage: "w-full h-30 object-cover block",
  bannerRemove: "absolute top-2 right-2",
  dropArea:
    "py-6 px-4 border border-dashed border-input rounded-lg cursor-pointer text-center transition-all duration-200 hover:border-primary hover:bg-primary/5",
  dropAreaError: "border-destructive",
  dropAreaDisabled: "cursor-not-allowed opacity-60",
  dropIcon: "text-[32px] text-muted-foreground mb-2",
  bannerLoading: "h-30 flex items-center justify-center border border-input rounded-md",
};

/** Minimal value shape: fits `ApiFile` and `{ id, url }` from the avatar mutation */
export interface IMediaFieldValue {
  id?: string;
  url: string;
}

interface IMediaFieldBaseProps<TValue extends IMediaFieldValue> {
  value: TValue | null;
  onChange: (value: TValue | null) => void;
  /**
   * `avatar`: 64px preview and buttons next to it (avatar, logo);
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

/** Opens the file dialog on a click on its children; the chosen file goes to `onSelect`. */
function FileSelect({
  accept,
  disabled,
  onSelect,
  children,
}: {
  accept: string;
  disabled?: boolean;
  onSelect: (file: File) => void;
  children: ReactNode;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div
      className="contents"
      onClick={() => {
        if (!disabled) {
          inputRef.current?.click();
        }
      }}
    >
      {children}
      <input
        ref={inputRef}
        type="file"
        hidden
        accept={accept}
        disabled={disabled}
        onClick={(event) => event.stopPropagation()}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) {
            onSelect(file);
          }
        }}
      />
    </div>
  );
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
      <FileSelect
        accept={props.accept ?? DEFAULT_ACCEPT}
        onSelect={handleBeforeUpload}
        disabled={busy}
      >
        {trigger}
      </FileSelect>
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
          <LoadingOutlined className="size-5 animate-spin text-muted-foreground" />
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
              variant="destructive"
              size="icon-sm"
              type="button"
              className={styles.bannerRemove}
              aria-label={removeLabel}
              disabled={disabled}
              onClick={() => onChange(null)}
              data-testid={testId ? `${testId}-remove-button` : undefined}
            >
              <DeleteOutlined />
            </Button>
          ) : null}
        </div>
      );
    }
    return (
      <>
        {withTrigger(
          <div
            className={cn(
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
            <div className="flex flex-col items-center justify-center">
              <UploadOutlined className={styles.dropIcon} />
              <Text tone="secondary" strong>
                {uploadLabel}
              </Text>
              {hint ? <Text tone="secondary">{hint}</Text> : null}
            </div>
          </div>,
        )}
        {cropModal}
      </>
    );
  }

  const frameClass = cn(styles.avatarFrame, shape === "circle" ? styles.circle : styles.rounded);

  return (
    <div className={styles.avatarRow}>
      <div className={frameClass}>
        {uploading ? (
          <LoadingOutlined className="size-5 animate-spin text-muted-foreground" />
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
      <div className="flex flex-col gap-2">
        <div className="flex gap-2">
          {withTrigger(
            <Button
              variant="outline"
              size="sm"
              type="button"
              disabled={busy}
              onClick={onPick ? handlePick : undefined}
              data-testid={testId ? `${testId}-upload-button` : undefined}
            >
              <UploadOutlined />
              {value
                ? (changeLabel ?? intl.formatMessage({ id: "admin.core.mediaField.change" }))
                : uploadLabel}
            </Button>,
          )}
          {value && clearable ? (
            <Button
              variant="ghost"
              size="sm"
              type="button"
              disabled={busy}
              onClick={() => onChange(null)}
              data-testid={testId ? `${testId}-remove-button` : undefined}
            >
              <DeleteOutlined />
              {removeLabel}
            </Button>
          ) : null}
        </div>
        {hint ? <Text className={styles.hint}>{hint}</Text> : null}
      </div>
      {cropModal}
    </div>
  );
}
