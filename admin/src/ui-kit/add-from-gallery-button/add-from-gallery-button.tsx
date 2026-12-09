"use client";

import { Button, type ButtonProps } from "antd";
import { LuFolderOpen } from "react-icons/lu";
import { FormattedMessage } from "react-intl";

/** Button that opens the media library. The calling component provides the selection action. */
export function AddFromGalleryButton({ children, icon, ...props }: ButtonProps) {
  return (
    <Button icon={icon ?? <LuFolderOpen />} {...props}>
      {children ?? <FormattedMessage id="admin.core.addFromGalleryButton.addFromGallery" />}
    </Button>
  );
}
