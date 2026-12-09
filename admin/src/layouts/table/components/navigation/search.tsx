import { formatAdminMessage } from "@/localization";
import { useIntl } from "react-intl";
import { createStyles } from "antd-style";
import { LuSearch as SearchOutlined, LuSettings as SettingOutlined } from "react-icons/lu";
import { Button, Dropdown, Flex, Input, Radio, Space, Typography } from "antd";
import { useState } from "react";

const useStyles = createStyles({
  input: {
    width: 250,
  },
});

export interface SearchOption {
  label: string;
  value: string;
}

export interface ISearchProps {
  options?: SearchOption[];
  searchValue?: string;
  property?: string;
  onChangeProperty?: (value: string) => void;
  onChangeSearchValue?: (value: string) => void;
  placeholder?: string;
}

export const Search = ({
  options = [],
  searchValue,
  property,
  onChangeProperty,
  onChangeSearchValue,
  placeholder: placeholderMessage = "admin.core.table.navigation.search.search",
}: ISearchProps) => {
  const adminIntl = useIntl();
  const placeholder = formatAdminMessage(adminIntl, placeholderMessage);
  const { styles } = useStyles();
  const [open, setOpen] = useState(false);

  const items = options.map(({ label, value: itemValue }) => ({
    label: (
      <Flex gap="small">
        <Radio checked={itemValue === property} />
        <Typography.Text>{label}</Typography.Text>
      </Flex>
    ),
    key: itemValue,
    "data-testid": `menu-item-${itemValue}`,
    onClick: () => onChangeProperty?.(itemValue),
  }));

  return (
    <Space.Compact>
      <Input
        value={searchValue}
        onChange={(e) => onChangeSearchValue?.(e.target.value)}
        prefix={<SearchOutlined />}
        placeholder={placeholder}
        className={styles.input}
        data-testid="search-input"
      />
      {options.length > 1 && (
        <Dropdown
          disabled={!options.length}
          open={open}
          onOpenChange={setOpen}
          trigger={["click"]}
          menu={{ items, className: "search-dropdown-menu" }}
          placement="bottomRight"
        >
          <Button icon={<SettingOutlined />} data-testid="search-dropdown-button" />
        </Dropdown>
      )}
    </Space.Compact>
  );
};
