"use client";

import { useIntl } from "react-intl";
import { ModalFrame, useModalStackContext } from "@/layouts/modals";
import type { AuditLogModalPayload } from "../modals";
import { AuditTimeline } from "../components";

export function AuditLogModal() {
  const intl = useIntl();
  const { payload } = useModalStackContext();
  const { entityId, entityName } = payload as AuditLogModalPayload;

  return (
    <ModalFrame
      title={intl.formatMessage({ id: "admin.system.auditLogModal.title" }, { name: entityName })}
      submit={null}
    >
      <AuditTimeline entityId={entityId} pageSize={20} showMoreInModal={false} />
    </ModalFrame>
  );
}
