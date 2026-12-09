"use client";

import { Button, ButtonProps, Flex, Typography } from "antd";
import { LuX as CloseOutlined } from "react-icons/lu";
import { createStyles } from "antd-style";
import { ReactNode } from "react";
import { useIntl, FormattedMessage } from "react-intl";
import { useModalLayoutContext } from "./modal-layout";
import { SUBMIT_KINDS } from "./submit-kind";

export interface IModalHeaderProps {
  title: ReactNode;
  rawTitle?: boolean;
  onClose?: () => void;
  /** Disables the close button and hides the ESC badge (for example, while saving) */
  closeDisabled?: boolean;
  submitButtonProps?: ButtonProps | null;
  extra?: ReactNode;
  /** Taken from `ModalLayout` by default */
  name?: string;
}

const useStyles = createStyles(({ token }) => ({
  header: {
    display: "flex",
    padding: 0,
    paddingRight: 16,
    height: 48,
    boxSizing: "border-box",
    justifyContent: "space-between",
    alignItems: "center",
    background: token.colorBgContainer,
    borderBottom: `1px solid ${token.colorBorderSecondary}`,
  },
  closeSection: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "0 12px",
    height: "100%",
    borderRight: `1px solid ${token.colorBorderSecondary}`,
  },
  closeButton: {
    color: token.colorTextSecondary,
    "&:hover": {
      color: token.colorText,
      background: token.colorBgTextHover,
    },
  },
  escBadge: {
    fontSize: 10,
    fontFamily: "inherit",
    padding: "2px 5px",
    background: token.colorBgContainerDisabled,
    border: `1px solid ${token.colorBorder}`,
    borderRadius: 4,
    color: token.colorTextSecondary,
  },
  titleWrapper: {
    height: "100%",
    paddingLeft: 16,
  },
  title: {
    paddingRight: 12,
    maxWidth: 1000,
    fontSize: token.fontSizeLG,
  },
}));

export const ModalHeader = ({
  name: nameProp,
  title,
  rawTitle = false,
  onClose,
  closeDisabled = false,
  submitButtonProps,
  extra = null,
}: IModalHeaderProps) => {
  const layout = useModalLayoutContext();
  const name = nameProp ?? layout?.name;
  const titleId = layout?.titleId;
  const adminIntl = useIntl();
  const { styles } = useStyles();
  const { children: submitButtonChildren, ...submitButtonRest } = submitButtonProps ?? {};

  return (
    <div className={styles.header}>
      <Flex align="center" style={{ height: "100%" }}>
        <div className={styles.closeSection}>
          <Button
            size="small"
            type="text"
            icon={<CloseOutlined />}
            onClick={onClose}
            disabled={closeDisabled}
            className={styles.closeButton}
            aria-label={adminIntl.formatMessage({
              id: "admin.core.modalHeader.closeModal",
            })}
            data-testid={`close-${name ? `${name}-` : ""}modal-button`}
          />
          {!closeDisabled && (
            <kbd className={styles.escBadge}>
              <FormattedMessage id="admin.core.modalHeader.esc" />
            </kbd>
          )}
        </div>
        <Flex gap={12} align="center" className={styles.titleWrapper}>
          {rawTitle ? (
            title
          ) : (
            <Typography.Text id={titleId} role="heading" aria-level={1} className={styles.title}>
              {title}
            </Typography.Text>
          )}
        </Flex>
      </Flex>
      <Flex gap={16} align="center">
        {extra}
        {submitButtonProps !== null && (
          <Button
            data-testid={`submit-${name ? `${name}-` : ""}form-button`}
            size="small"
            type="primary"
            {...submitButtonRest}
          >
            {submitButtonChildren ?? <FormattedMessage id={SUBMIT_KINDS.save} />}
          </Button>
        )}
      </Flex>
    </div>
  );
};
