"use client";

import { formatAdminMessage } from "@/localization";

import { useState, useCallback } from "react";
import { ImageCrop, type ImageCropProps } from "./image-crop";
import { useIntl } from "react-intl";
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "zaytra/admin";

// ============================================================================
// Types
// ============================================================================

export interface ImageCropModalProps extends Omit<
  ImageCropProps,
  "onCancel" | "onApply" | "showActions" | "onCropChange"
> {
  /** Whether the modal is visible */
  open: boolean;
  /** Modal title (default: "Crop Image") */
  title?: string;
  /** Called when crop is applied */
  onApply: (croppedImageUrl: string) => void;
  /** Called when modal is closed */
  onClose: () => void;
}

// ============================================================================
// Component
// ============================================================================

export const ImageCropModal = ({
  open,
  title: titleMessage = "admin.core.imageCrop.imageCropModal.cropImage",
  onClose,
  onApply,
  ...cropProps
}: ImageCropModalProps) => {
  const adminIntl = useIntl();
  const title = formatAdminMessage(adminIntl, titleMessage);
  const [croppedUrl, setCroppedUrl] = useState<string | null>(null);

  const handleCropChange = useCallback((url: string | null) => {
    setCroppedUrl(url);
  }, []);

  const handleOk = useCallback(() => {
    if (croppedUrl) {
      onApply(croppedUrl);
      onClose();
    }
  }, [croppedUrl, onApply, onClose]);

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="sm:max-w-[800px]">
        <DialogHeader>
          <DialogTitle className="text-base font-medium">{title}</DialogTitle>
        </DialogHeader>
        {open ? (
          <ImageCrop
            {...cropProps}
            showActions={false}
            onApply={handleOk}
            onCropChange={handleCropChange}
          />
        ) : null}
        <DialogFooter>
          <Button variant="outline" size="sm" type="button" onClick={onClose}>
            {adminIntl.formatMessage({ id: "admin.core.confirm.cancel" })}
          </Button>
          <Button size="sm" type="button" disabled={!croppedUrl} onClick={handleOk}>
            {adminIntl.formatMessage({ id: "admin.core.imageCrop.imageCropModal.apply" })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
