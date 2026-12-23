"use client";

import type { ReactNode } from "react";
import { LuFolderOpen } from "react-icons/lu";
import { FormattedMessage } from "react-intl";
import { Button, type ButtonProps } from "zaytra/admin";

/** Button that opens the media library. The calling component provides the selection action. */
export function AddFromGalleryButton({
  children,
  icon,
  ...props
}: ButtonProps & { icon?: ReactNode }) {
  return (
    <Button variant="outline" type="button" {...props}>
      {icon ?? <LuFolderOpen />}
      {children ?? <FormattedMessage id="admin.core.addFromGalleryButton.addFromGallery" />}
    </Button>
  );
}
