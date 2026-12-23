"use client";

import { DataLayout } from "@/layouts/data";
import { EmptyState } from "zaytra/admin";
import { LuInbox } from "react-icons/lu";
import { FormattedMessage } from "react-intl";

interface EmptySectionPageProps {
  name: string;
  title: string;
}

export const EmptySectionPage = ({ name, title }: EmptySectionPageProps) => (
  <DataLayout fullWidth name={name} title={title}>
    <div
      style={{
        flex: 1,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <EmptyState
        className="w-full max-w-md py-10"
        icon={<LuInbox className="size-10" />}
        title={title}
        description={
          <>
            {title} <FormattedMessage id="admin.core.emptySectionPage.isComingSoon" />
          </>
        }
      />
    </div>
  </DataLayout>
);
