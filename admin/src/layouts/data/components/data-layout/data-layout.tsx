"use client";

import { createContext, useContext, ReactNode, Children, isValidElement, useMemo } from "react";
import { createStyles } from "antd-style";
import { Badge, Button, Dropdown, Typography, Flex, Spin } from "antd";
import type { MenuProps } from "antd";
import {
  LuArrowLeft as ArrowLeftOutlined,
  LuEllipsis as EllipsisOutlined,
  LuPlus as PlusOutlined,
} from "react-icons/lu";
import { useIntl, FormattedMessage } from "react-intl";

// ============================================================================
// Styles
// ============================================================================

const useStyles = createStyles(({ token }) => ({
  layout: {
    backgroundColor: token.colorBgLayout,
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "column",
    height: "100%",
    maxWidth: "100%",
    minWidth: 0,
    overflowX: "clip",
    paddingTop: token.padding,
    paddingLeft: token.padding,
    paddingRight: token.padding,
    width: "100%",
  },
  frame: {
    width: "100%",
    maxWidth: 800,
    minWidth: 0,
    marginInline: "auto",
    display: "flex",
    flexDirection: "column",
    flex: 1,
    minHeight: 0,
  },
  frameFullWidth: {
    maxWidth: "none",
  },
  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    minHeight: 32,
    marginBottom: token.padding,
  },
  toolbar: {
    marginBottom: token.padding,
  },
  toolbarSticky: {
    position: "sticky",
    top: -4,
    zIndex: 100,
    margin: `0 -${token.padding}px`,
    padding: `0 ${token.padding}px ${token.paddingSM}px`,
  },
  toolbarInner: {
    display: "flex",
    alignItems: "center",
    gap: token.paddingXS,
  },
  toolbarLeft: {
    display: "flex",
    alignItems: "center",
    gap: token.paddingXS,
    flex: 1,
  },
  toolbarCenter: {
    display: "flex",
    alignItems: "center",
    gap: token.paddingXS,
  },
  toolbarRight: {
    display: "flex",
    alignItems: "center",
    gap: token.paddingXS,
  },
  content: {
    boxSizing: "border-box",
    flex: 1,
    minHeight: 0,
    minWidth: 0,
    "& > *": {
      boxSizing: "border-box",
    },
  },
  footer: {
    marginTop: token.padding,
    paddingBottom: token.padding,
  },
  footerSticky: {
    position: "sticky",
    bottom: 0,
    zIndex: 100,
    background: token.colorBgContainer,
    margin: `0 -${token.padding}px`,
    padding: `${token.paddingSM}px ${token.padding}px ${token.padding}px`,
  },
  footerInner: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
  },
  title: {
    paddingRight: token.paddingSM,
  },
  backButton: {
    color: token.colorTextSecondary,
    flex: "none",
    "&:hover": {
      color: token.colorText,
      background: token.colorBgTextHover,
    },
  },
}));

// ============================================================================
// Context
// ============================================================================

interface IDataLayoutContext {
  loading?: boolean;
}

const DataLayoutContext = createContext<IDataLayoutContext>({});

export const useDataLayoutContext = () => useContext(DataLayoutContext);

// ============================================================================
// Compound Components
// ============================================================================

// --- Header ---

interface IHeaderProps {
  children: ReactNode;
  className?: string;
}

const Header = ({ children, className }: IHeaderProps) => {
  const { styles, cx } = useStyles();
  return <div className={cx(styles.header, className)}>{children}</div>;
};

Header.displayName = "DataLayout.Header";

// --- Header Title ---

interface ITitleProps {
  children: ReactNode;
  count?: number;
}

const Title = ({ children, count }: ITitleProps) => {
  const { styles } = useStyles();

  return (
    <Badge
      data-testid="page-title-wrapper"
      data-count={count}
      color="var(--ant-color-text)"
      count={count}
      overflowCount={9999}
      offset={[count && count > 9 ? 6 : 0, 5]}
    >
      <Typography.Title level={4} className={styles.title} data-testid="page-title">
        {children}
      </Typography.Title>
    </Badge>
  );
};

Title.displayName = "DataLayout.Title";

// --- Header Actions ---

interface IHeaderActionsProps {
  children: ReactNode;
}

const HeaderActions = ({ children }: IHeaderActionsProps) => {
  return (
    <Flex gap="middle" align="center">
      {children}
    </Flex>
  );
};

HeaderActions.displayName = "DataLayout.HeaderActions";

// --- Toolbar ---

interface IToolbarProps {
  children?: ReactNode;
  left?: ReactNode;
  center?: ReactNode;
  right?: ReactNode;
  sticky?: boolean;
  className?: string;
}

const Toolbar = ({ children, left, center, right, sticky = true, className }: IToolbarProps) => {
  const { styles, cx } = useStyles();

  // If children provided, render as-is
  if (children) {
    return (
      <div className={cx(sticky ? styles.toolbarSticky : styles.toolbar, className)}>
        {children}
      </div>
    );
  }

  // Otherwise use slots
  return (
    <div className={cx(sticky ? styles.toolbarSticky : styles.toolbar, className)}>
      <div className={styles.toolbarInner}>
        {left && <div className={styles.toolbarLeft}>{left}</div>}
        {center && <div className={styles.toolbarCenter}>{center}</div>}
        {right && <div className={styles.toolbarRight}>{right}</div>}
      </div>
    </div>
  );
};

Toolbar.displayName = "DataLayout.Toolbar";

// --- Toolbar slots (for composition) ---

const ToolbarLeft = ({ children }: { children: ReactNode }) => {
  const { styles } = useStyles();
  return <div className={styles.toolbarLeft}>{children}</div>;
};
ToolbarLeft.displayName = "DataLayout.Toolbar.Left";

const ToolbarCenter = ({ children }: { children: ReactNode }) => {
  const { styles } = useStyles();
  return <div className={styles.toolbarCenter}>{children}</div>;
};
ToolbarCenter.displayName = "DataLayout.Toolbar.Center";

const ToolbarRight = ({ children }: { children: ReactNode }) => {
  const { styles } = useStyles();
  return <div className={styles.toolbarRight}>{children}</div>;
};
ToolbarRight.displayName = "DataLayout.Toolbar.Right";

// --- Content ---

interface IContentProps {
  children: ReactNode;
  className?: string;
}

const Content = ({ children, className }: IContentProps) => {
  const { styles, cx } = useStyles();
  const { loading } = useDataLayoutContext();

  if (loading) {
    return (
      <div className={cx(styles.content, className)}>
        <Flex justify="center" align="center" style={{ height: "100%", minHeight: 200 }}>
          <Spin size="large" />
        </Flex>
      </div>
    );
  }

  return <div className={cx(styles.content, className)}>{children}</div>;
};

Content.displayName = "DataLayout.Content";

// --- Footer ---

interface IFooterProps {
  children?: ReactNode;
  left?: ReactNode;
  right?: ReactNode;
  sticky?: boolean;
  className?: string;
}

const Footer = ({ children, left, right, sticky = true, className }: IFooterProps) => {
  const { styles, cx } = useStyles();

  // If children provided, render as-is
  if (children) {
    return (
      <div className={cx(sticky ? styles.footerSticky : styles.footer, className)}>{children}</div>
    );
  }

  // Otherwise use slots
  return (
    <div className={cx(sticky ? styles.footerSticky : styles.footer, className)}>
      <div className={styles.footerInner}>
        <div>{left}</div>
        <div>{right}</div>
      </div>
    </div>
  );
};

Footer.displayName = "DataLayout.Footer";

// ============================================================================
// Main Component
// ============================================================================

export interface IDataLayoutProps {
  children: ReactNode;

  // Quick props (shortcuts for simple cases)
  title?: ReactNode;
  count?: number;
  actions?: DataLayoutAction[];
  extra?: ReactNode;
  toolbar?: ReactNode;
  footer?: ReactNode;
  onBack?: () => void;
  onCreate?: (() => void) | null;

  // Behavior
  loading?: boolean;
  stickyToolbar?: boolean;
  stickyFooter?: boolean;
  fullWidth?: boolean;

  // Testing
  name?: string;
  className?: string;
}

export interface DataLayoutAction {
  key: string;
  label: ReactNode;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
  testId?: string;
}

export const DataLayout = ({
  children,
  title,
  count,
  actions,
  extra,
  toolbar,
  footer,
  onBack,
  onCreate,
  loading,
  stickyToolbar = true,
  stickyFooter = true,
  fullWidth = false,
  name,
  className,
}: IDataLayoutProps) => {
  const adminIntl = useIntl();
  const { styles, cx } = useStyles();

  const actionItems: MenuProps["items"] = actions?.map((action) => ({
    key: action.key,
    label: action.testId ? <span data-testid={action.testId}>{action.label}</span> : action.label,
    icon: action.icon,
    danger: action.danger,
    disabled: action.disabled,
    onClick: action.onClick,
  }));

  // Parse children to find compound components
  const slots = useMemo(() => {
    const result: {
      header: ReactNode | null;
      toolbar: ReactNode | null;
      content: ReactNode[];
      footer: ReactNode | null;
    } = {
      header: null,
      toolbar: null,
      content: [],
      footer: null,
    };

    Children.forEach(children, (child) => {
      if (!isValidElement(child)) {
        result.content.push(child);
        return;
      }

      const displayName = (child.type as { displayName?: string })?.displayName;

      switch (displayName) {
        case "DataLayout.Header":
          result.header = child;
          break;
        case "DataLayout.Toolbar":
          result.toolbar = child;
          break;
        case "DataLayout.Footer":
          result.footer = child;
          break;
        case "DataLayout.Content":
          result.content.push(child);
          break;
        default:
          result.content.push(child);
      }
    });

    return result;
  }, [children]);

  // Determine what to render for each section
  const headerNode =
    slots.header ??
    ((title || extra || actions?.length || onBack || onCreate) && (
      <Header>
        <Flex align="center" gap="small">
          {onBack ? (
            <Button
              type="text"
              icon={<ArrowLeftOutlined />}
              aria-label={adminIntl.formatMessage({
                id: "admin.core.data.dataLayout.back",
              })}
              className={styles.backButton}
              onClick={onBack}
            />
          ) : null}
          {title && <Title count={count}>{title}</Title>}
        </Flex>
        {(extra || actions?.length || onCreate) && (
          <HeaderActions>
            {extra}
            {actions?.length ? (
              <Dropdown menu={{ items: actionItems }} trigger={["click"]} placement="bottomRight">
                <Button
                  icon={<EllipsisOutlined />}
                  aria-label={adminIntl.formatMessage({
                    id: "admin.core.data.dataLayout.actions",
                    defaultMessage: "Actions",
                  })}
                  data-testid="data-layout-actions-button"
                />
              </Dropdown>
            ) : null}
            {onCreate ? (
              <Button
                icon={<PlusOutlined />}
                onClick={onCreate}
                data-testid="data-layout-create-button"
              >
                <FormattedMessage id="admin.core.data.dataLayout.new" />
              </Button>
            ) : null}
          </HeaderActions>
        )}
      </Header>
    ));

  const toolbarNode =
    slots.toolbar ?? (toolbar && <Toolbar sticky={stickyToolbar}>{toolbar}</Toolbar>);

  const footerNode = slots.footer ?? (footer && <Footer sticky={stickyFooter}>{footer}</Footer>);

  const contextValue = useMemo(() => ({ loading }), [loading]);

  return (
    <DataLayoutContext.Provider value={contextValue}>
      <div
        className={cx(styles.layout, className)}
        data-testid={name ? `${name}-layout` : "data-layout"}
      >
        {headerNode}
        <div className={cx(styles.frame, fullWidth && styles.frameFullWidth)}>
          {toolbarNode}
          <Content>{slots.content}</Content>
          {footerNode}
        </div>
      </div>
    </DataLayoutContext.Provider>
  );
};

// Attach compound components
DataLayout.Header = Header;
DataLayout.Title = Title;
DataLayout.HeaderActions = HeaderActions;
DataLayout.Toolbar = Toolbar;
DataLayout.ToolbarLeft = ToolbarLeft;
DataLayout.ToolbarCenter = ToolbarCenter;
DataLayout.ToolbarRight = ToolbarRight;
DataLayout.Content = Content;
DataLayout.Footer = Footer;
