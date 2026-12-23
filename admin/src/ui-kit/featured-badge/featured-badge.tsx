"use client";

import { LuStar as StarFilled } from "react-icons/lu";
import { FormattedMessage } from "react-intl";

import { cn, Badge } from "zaytra/admin";

const styles = {
  featuredBadge: "absolute top-2 left-2 z-[1]",
};

interface IFeaturedBadgeProps {
  showIcon?: boolean;
  className?: string;
}

export const FeaturedBadge = ({ showIcon = true, className }: IFeaturedBadgeProps) => {
  return (
    <Badge className={cn(styles.featuredBadge, className)}>
      {showIcon ? <StarFilled /> : null}
      <FormattedMessage id="admin.core.featuredBadge.featured" />
    </Badge>
  );
};
