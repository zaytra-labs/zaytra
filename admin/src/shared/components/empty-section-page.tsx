"use client";

import { DataLayout } from "@/layouts/data";
import { EmptyState } from "zaytra/admin";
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
        title={
          <>
            {title} <FormattedMessage id="admin.core.emptySectionPage.isComingSoon" />
          </>
        }
      />
    </div>
  </DataLayout>
);
