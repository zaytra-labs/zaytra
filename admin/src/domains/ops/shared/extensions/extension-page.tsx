"use client";

import { useIntl } from "react-intl";
import { EmptyState } from "zaytra/admin";
import { DataLayout } from "@/layouts/data";
import type { ModulePageProps } from "@/registry";
import { OpsErrorState } from "../components/ops-error";
import { OperatorSlot, useOperatorExtensions, useOperatorPlacements } from "./operator-extensions";

const messages = {
  missing: {
    id: "admin.ops.extensions.missing",
    defaultMessage: "This console page is not available to your role.",
  },
};

/** A `platform.navigation` contribution rendered as a console page. */
export default function OperatorExtensionPage({ pathParams }: ModulePageProps) {
  const intl = useIntl();
  const { loading, error, refetch } = useOperatorExtensions();
  const items = useOperatorPlacements("platform.navigation");
  const item = items.find(
    (entry) => entry.descriptor.key === pathParams.extension && entry.slot.id === pathParams.slot,
  );
  if (!item) {
    return (
      <DataLayout loading={loading}>
        {error ? (
          <OpsErrorState error={error} onRetry={() => void refetch().catch(() => undefined)} />
        ) : (
          !loading && <EmptyState title={intl.formatMessage(messages.missing)} />
        )}
      </DataLayout>
    );
  }
  return (
    <DataLayout title={item.slot.label ?? item.descriptor.displayName}>
      <OperatorSlot item={item} />
    </DataLayout>
  );
}
