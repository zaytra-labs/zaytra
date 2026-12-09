"use client";

import { createStyles } from "antd-style";
import { LuStar as StarFilled } from "react-icons/lu";
import { Tag } from "antd";
import { FormattedMessage } from "react-intl";

const useStyles = createStyles(() => ({
  featuredBadge: {
    position: "absolute",
    top: 8,
    left: 8,
    zIndex: 1,
  },
}));

interface IFeaturedBadgeProps {
  showIcon?: boolean;
  className?: string;
}

export const FeaturedBadge = ({ showIcon = true, className }: IFeaturedBadgeProps) => {
  const { styles, cx } = useStyles();

  return (
    <Tag
      variant="outlined"
      icon={showIcon ? <StarFilled /> : null}
      className={cx(styles.featuredBadge, className)}
      color="green"
    >
      <FormattedMessage id="admin.core.featuredBadge.featured" />
    </Tag>
  );
};
