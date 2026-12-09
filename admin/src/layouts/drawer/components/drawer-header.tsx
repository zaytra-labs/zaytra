import { formatAdminMessage } from "@/localization";
import { useIntl } from "react-intl";
import { createStyles } from "antd-style";
import { MdArrowBack } from "react-icons/md";
import { Badge, Button, ButtonProps, Flex, Typography } from "antd";
import { ReactNode } from "react";

const useStyles = createStyles(({ token }) => ({
  header: {
    display: "flex",
    padding: `${token.padding}px ${token.paddingLG}px`,
    justifyContent: "space-between",
    alignItems: "center",
    background: token.colorBgLayout,
  },
  title: {
    paddingRight: token.paddingSM,
    maxWidth: 1000,
  },
}));

export interface IDrawerHeaderProps {
  children?: ReactNode;
  title: ReactNode;
  onClose?: () => void;
  statusSelectProps?: ReactNode;
  submitButtonProps?: ButtonProps | null;
  onSubmitAndExit?: () => void;
  extra?: ReactNode;
  name?: string;
  badgeCount?: number;
  saveLabel?: string;
  saveAndExitLabel?: string;
}

export const DrawerHeader = ({
  name,
  title,
  onClose,
  submitButtonProps,
  onSubmitAndExit,
  extra = null,
  badgeCount = 0,
  saveLabel: saveLabelMessage = "admin.core.drawer.drawerHeader.save",
  saveAndExitLabel: saveAndExitLabelMessage = "admin.core.drawer.drawerHeader.saveAndExit",
}: IDrawerHeaderProps) => {
  const adminIntl = useIntl();
  const saveLabel = formatAdminMessage(adminIntl, saveLabelMessage);
  const saveAndExitLabel = formatAdminMessage(adminIntl, saveAndExitLabelMessage);
  const { styles } = useStyles();

  return (
    <div className={styles.header}>
      <Flex gap="middle" align="center">
        <Button
          icon={<MdArrowBack />}
          onClick={onClose}
          data-testid={`close-${name ? `${name}-` : ""}drawer-button`}
        />
        <Badge
          data-testid="page-title-wrapper"
          data-count={badgeCount}
          color="var(--ant-color-text)"
          count={badgeCount}
          overflowCount={9999}
          offset={[badgeCount > 9 ? 6 : 0, 5]}
        >
          <Typography.Title level={4} className={styles.title} ellipsis={{ rows: 1 }}>
            {title}
          </Typography.Title>
        </Badge>
      </Flex>
      <Flex gap="middle" align="center">
        {extra}
        {submitButtonProps !== null && (
          <>
            {onSubmitAndExit && (
              <Button
                loading={submitButtonProps?.loading}
                disabled={submitButtonProps?.disabled}
                onClick={onSubmitAndExit}
                data-testid={`submit-and-exit-${name ? `${name}-` : ""}button`}
              >
                {saveAndExitLabel}
              </Button>
            )}
            <Button
              data-testid={`submit-${name ? `${name}-` : ""}form-button`}
              type="primary"
              children={saveLabel}
              {...submitButtonProps}
            />
          </>
        )}
      </Flex>
    </div>
  );
};
