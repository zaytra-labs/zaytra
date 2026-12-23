"use client";
import { useState, useRef } from "react";
import { LuTriangleAlert } from "react-icons/lu";
import { useIntl, FormattedMessage } from "react-intl";
import { useAuditComment } from "../hooks";
import { Alert, AlertTitle, Button, Textarea } from "zaytra/admin";

export function CommentComposer({
  entityId,
  refresh,
}: {
  entityId: string;
  refresh: () => Promise<unknown>;
}) {
  const intl = useIntl();
  const [message, setMessage] = useState("");
  const [failure, setFailure] = useState("");
  const key = useRef<string | null>(null);
  const { createComment, loading } = useAuditComment();
  const label = intl.formatMessage({
    id: "admin.system.audit.comment",
    defaultMessage: "Add a comment",
  });
  async function submit() {
    setFailure("");
    try {
      const response = await createComment({
        entityId,
        message,
        clientMutationId: (key.current ??= crypto.randomUUID()),
      });
      if (!response.comment) {
        setFailure(response.userErrors[0]?.message ?? label);
        return;
      }
      key.current = null;
      setMessage("");
      await refresh();
    } catch {
      setFailure(
        intl.formatMessage({
          id: "admin.system.audit.retry",
          defaultMessage: "Could not confirm the change. Refresh the activity or retry.",
        }),
      );
    }
  }
  return (
    <div className="flex flex-col gap-2">
      <Textarea
        aria-label={label}
        placeholder={label}
        disabled={loading}
        maxLength={5000}
        value={message}
        onChange={(e) => {
          key.current = null;
          setFailure("");
          setMessage(e.target.value);
        }}
      />
      {failure && (
        <Alert variant="destructive">
          <LuTriangleAlert aria-hidden />
          <AlertTitle>{failure}</AlertTitle>
        </Alert>
      )}
      <Button
        variant="outline"
        type="button"
        disabled={!message.trim()}
        loading={loading}
        onClick={submit}
      >
        <FormattedMessage id="admin.system.audit.post" defaultMessage="Post comment" />
      </Button>
    </div>
  );
}
