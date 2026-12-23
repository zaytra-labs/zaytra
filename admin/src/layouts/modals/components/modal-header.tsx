"use client";

import { LuX as CloseOutlined } from "react-icons/lu";
import { ReactNode } from "react";
import { useIntl, FormattedMessage } from "react-intl";
import { useModalLayoutContext } from "./modal-layout";
import { SUBMIT_KINDS } from "./submit-kind";
import { Button, Text, cn, type ButtonProps } from "zaytra/admin";

export interface IModalHeaderProps {
  title: ReactNode;
  /** Badges right after the title */
  titleExtra?: ReactNode;
  onClose?: () => void;
  /** Disables the close button and hides the ESC badge (for example, while saving) */
  closeDisabled?: boolean;
  submitButtonProps?: ButtonProps | null;
  extra?: ReactNode;
  /** Taken from `ModalLayout` by default */
  name?: string;
}

const styles = {
  header:
    "flex p-0 pr-4 h-12 box-border justify-between items-center bg-card border-b border-b-border",
  closeSection: "flex items-center gap-2 py-0 px-3 h-full border-r border-r-border",
  escBadge:
    "text-[10px] [font-family:inherit] py-0.5 px-1.25 bg-muted border border-input rounded-sm text-muted-foreground",
  titleWrapper: "h-full pl-4",
  title: "max-w-250 text-base font-medium",
};

export const ModalHeader = ({
  name: nameProp,
  title,
  titleExtra,
  onClose,
  closeDisabled = false,
  submitButtonProps,
  extra = null,
}: IModalHeaderProps) => {
  const layout = useModalLayoutContext();
  const name = nameProp ?? layout?.name;
  const titleId = layout?.titleId;
  const adminIntl = useIntl();
  const { children: submitButtonChildren, ...submitButtonRest } = submitButtonProps ?? {};

  return (
    <div className={styles.header}>
      <div className="flex items-center" style={{ height: "100%" }}>
        <div className={styles.closeSection}>
          <Button
            variant="ghost"
            size="icon-sm"
            type="button"
            onClick={onClose}
            disabled={closeDisabled}
            aria-label={adminIntl.formatMessage({
              id: "admin.core.modalHeader.closeModal",
            })}
            data-testid={`close-${name ? `${name}-` : ""}modal-button`}
          >
            <CloseOutlined />
          </Button>
          {!closeDisabled && (
            <kbd className={styles.escBadge}>
              <FormattedMessage id="admin.core.modalHeader.esc" />
            </kbd>
          )}
        </div>
        <div className={cn("flex gap-2 items-center", styles.titleWrapper)}>
          <Text id={titleId} role="heading" aria-level={1} className={styles.title}>
            {title}
          </Text>
          {titleExtra}
        </div>
      </div>
      <div className="flex gap-4 items-center">
        {extra}
        {submitButtonProps !== null && (
          <Button
            size="sm"
            type="button"
            data-testid={`submit-${name ? `${name}-` : ""}form-button`}
            {...submitButtonRest}
          >
            {submitButtonChildren ?? <FormattedMessage id={SUBMIT_KINDS.save} />}
          </Button>
        )}
      </div>
    </div>
  );
};
