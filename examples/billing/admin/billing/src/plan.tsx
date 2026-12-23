import { gql } from "@apollo/client";
import { useRef, useState } from "react";
import { Button, Stack, useAdminGraphql, useAdminNotifications } from "zaytra/admin";
import { Workspace } from "./workspace";
import { Plans } from "./shared";

const mutations = {
  billingCheckout: gql`
    mutation OpenCheckout($commandKey: String!) {
      billingCheckout(commandKey: $commandKey)
    }
  `,
  billingPortal: gql`
    mutation ManageBilling($commandKey: String!) {
      billingPortal(commandKey: $commandKey)
    }
  `,
};

function Sessions() {
  const api = useAdminGraphql();
  const notice = useAdminNotifications();
  const [busy, setBusy] = useState(false);
  const keys = useRef<Partial<Record<keyof typeof mutations, string>>>({});
  async function open(field: keyof typeof mutations) {
    setBusy(true);
    try {
      const commandKey = (keys.current[field] ??= crypto.randomUUID());
      const result = await api.mutate<Record<string, string>, { commandKey: string }>(
        mutations[field],
        { commandKey },
      );
      const url = new URL(result[field]!);
      if (
        url.protocol !== "http:" ||
        url.hostname !== "127.0.0.1" ||
        !url.pathname.startsWith("/mock/session/")
      )
        throw Error("Unexpected provider");
      delete keys.current[field];
      location.assign(url.href);
    } catch {
      notice.error("Could not open the demo provider. Retry or refresh the page.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Stack wrap gap={8}>
      <Button disabled={busy} type="button" onClick={() => void open("billingCheckout")}>
        Start Pro · $29/month
      </Button>
      <Button
        disabled={busy}
        variant="outline"
        type="button"
        onClick={() => void open("billingPortal")}
      >
        Manage billing
      </Button>
    </Stack>
  );
}

export default function Plan() {
  return (
    <Workspace>
      {(value) => (
        <Stack direction="column" gap={16}>
          <Plans value={value} />
          {value.canManage && <Sessions />}
        </Stack>
      )}
    </Workspace>
  );
}
