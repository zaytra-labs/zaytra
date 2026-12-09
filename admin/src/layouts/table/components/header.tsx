import { createStyles } from "antd-style";
import { LuPlus as PlusOutlined } from "react-icons/lu";
import { Badge, Button, Flex, Typography } from "antd";
import { ReactNode } from "react";
import { FormattedMessage } from "react-intl";

const useStyles = createStyles(({ token }) => ({
  title: {
    paddingRight: token.paddingSM,
  },
}));

export interface ITableLayoutHeaderProps {
  count?: number;
  title?: string;
  create?: () => void;
  loading?: boolean;
  extra?: ReactNode;
}

export const TableLayoutHeader = ({
  count = 0,
  title,
  create,
  extra = null,
}: ITableLayoutHeaderProps) => {
  const { styles } = useStyles();

  return (
    <Flex style={{ height: 32 }} justify="space-between" align="center">
      <Badge
        data-testid="page-title-wrapper"
        data-count={count}
        color="var(--ant-color-text)"
        count={count}
        overflowCount={9999}
        offset={[count > 9 ? 6 : 0, 5]}
      >
        <Typography.Title data-testid="page-title" level={4} className={styles.title}>
          {title}
        </Typography.Title>
      </Badge>
      {create && (
        <Flex gap="middle" align="center">
          {extra}
          <Button
            icon={<PlusOutlined />}
            type="primary"
            onClick={create}
            data-testid="create-button"
          >
            <FormattedMessage id="admin.core.table.header.create" />
          </Button>
        </Flex>
      )}
    </Flex>
  );
};
