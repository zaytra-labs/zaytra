"use client";

import { useIntl } from "react-intl";
import { RecordFields, Text, type ConfirmPreset } from "zaytra/admin";
import { formatDate } from "../../shared/format";

const messages = {
  requestDeletion: {
    id: "admin.ops.organization.requestDeletion",
    defaultMessage: "Request deletion",
  },
  requestTitle: {
    id: "admin.ops.organization.requestTitle",
    defaultMessage: "Request deletion of {name}?",
  },
  requestConfirm: {
    id: "admin.ops.organization.requestConfirm",
    defaultMessage:
      "The organization and its projects close now. It can be restored for 30 days, then it is purged.",
  },
  restore: { id: "admin.ops.organization.restore", defaultMessage: "Restore" },
  restoreTitle: { id: "admin.ops.organization.restoreTitle", defaultMessage: "Restore {name}?" },
  restoreConfirm: {
    id: "admin.ops.organization.restoreConfirm",
    defaultMessage:
      "Deletion request {id} is cancelled and the organization returns to its state before the request.",
  },
  closed: { id: "admin.ops.organization.closed", defaultMessage: "Closed" },
  purgeDeadline: { id: "admin.ops.organization.purgeDeadline", defaultMessage: "Purge deadline" },
};

/** Confirmation of a deletion request; the operator types the handle of the organization. */
export function useDeletionConfirm() {
  const intl = useIntl();
  return ({ name, handle }: { name: string; handle: string }) =>
    ({
      kind: "typeToConfirm",
      confirmText: handle,
      title: intl.formatMessage(messages.requestTitle, { name }),
      content: intl.formatMessage(messages.requestConfirm),
      okText: intl.formatMessage(messages.requestDeletion),
    }) satisfies ConfirmPreset;
}

/** Confirmation of a restore, with the dates of the deletion request it cancels. */
export function useRestoreConfirm() {
  const intl = useIntl();
  return (
    name: string,
    request: { requestId: string; cutoffAt?: string | null; purgeDeadlineAt?: string | null },
  ) =>
    ({
      kind: "default",
      title: intl.formatMessage(messages.restoreTitle, { name }),
      content: (
        <div className="flex flex-col gap-4">
          <p className="m-0">
            {intl.formatMessage(messages.restoreConfirm, {
              id: (
                <Text key="id" code title={request.requestId}>
                  {request.requestId.slice(0, 8)}…
                </Text>
              ),
            })}
          </p>
          <RecordFields
            items={[
              { label: intl.formatMessage(messages.closed), value: formatDate(request.cutoffAt) },
              {
                label: intl.formatMessage(messages.purgeDeadline),
                value: formatDate(request.purgeDeadlineAt),
              },
            ]}
          />
        </div>
      ),
      okText: intl.formatMessage(messages.restore),
    }) satisfies ConfirmPreset;
}
