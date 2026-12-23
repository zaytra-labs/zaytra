/**
 * @e2eScope Members
 * @e2e UI-ownr — Accept an ownership transfer; only the owner sees the deletion
 * @e2e UI-owac — Ask for a fresh sign-in before an acceptance and repeat it after a lost answer
 */
"use client";
import { gql } from "@apollo/client";
import { useQuery, useMutation, useApolloClient } from "@apollo/client/react";
import { useState, useRef } from "react";
import { useIntl } from "react-intl";
import { useCommandKeys } from "@/hooks/use-command-keys";
import { useFormatBytes } from "@/shared/hooks/use-format-bytes";
import { ORGANIZATION_QUERY, ORGANIZATION_MEMBERS_QUERY, ORGANIZATIONS_QUERY } from "./graphql";
import { useCreateOrganization } from "./hooks/use-create-organization";
import type { ApiCapacity, ApiOwnershipOffer } from "@/graphql/types";
import { LuCircleCheck, LuTriangleAlert } from "react-icons/lu";
import { Alert, AlertTitle, Button } from "zaytra/admin";
const OWNERSHIP_OFFERS_QUERY = gql`
  query OwnershipOffers {
    ownershipOffers {
      id
      kind
      displayName
      handle
    }
  }
`;
const ACCEPT_OWNERSHIP_MUTATION = gql`
  mutation AcceptOwnership($id: ID!, $input: OrganizationOwnershipOperationInput!) {
    organizationUpdate(organizationId: $id, operations: { ownership: $input }) {
      organization {
        id
      }
      userErrors {
        message
        code
      }
    }
  }
`;
const WORKSPACE_CAPACITY_QUERY = gql`
  query WorkspaceCapacity {
    organizationCapacity {
      key
      kind
      enabled
      value
      reserved
      limit
      mode
      available
      stale
      observedAt
    }
  }
`;
export function Capacity() {
  const intl = useIntl();
  const formatBytes = useFormatBytes();
  const { data, error } = useQuery<{ organizationCapacity: ApiCapacity[] }>(
    WORKSPACE_CAPACITY_QUERY,
    { fetchPolicy: "network-only" },
  );
  if (error) {
    return (
      <Alert>
        <LuTriangleAlert aria-hidden />
        <AlertTitle>{intl.formatMessage({ id: "admin.workspace.capacity.loadFailed" })}</AlertTitle>
      </Alert>
    );
  }
  const unknown = intl.formatMessage({ id: "admin.workspace.capacity.unknown" });
  if (!data?.organizationCapacity.length) {
    return null;
  }
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      {data.organizationCapacity.map((o) => {
        // A limit of an installed service without a translated name is shown by its key.
        const nameId = `admin.workspace.capacity.limit.${o.key}`;
        const name = nameId in intl.messages ? intl.formatMessage({ id: nameId }) : o.key;
        const number = (n?: number | null) =>
          n == null ? unknown : o.key.endsWith("Bytes") ? formatBytes(n) : intl.formatNumber(n);
        if (!o.available) {
          return (
            <p key={o.key}>
              {name} · {intl.formatMessage({ id: "admin.workspace.capacity.unavailable" })}
            </p>
          );
        }
        const status = o.stale
          ? "admin.workspace.capacity.stale"
          : "admin.workspace.capacity.current";
        if (o.kind !== "GAUGE") {
          const term =
            o.kind === "MAX"
              ? number(o.limit)
              : o.enabled == null
                ? unknown
                : intl.formatMessage({
                    id: o.enabled
                      ? "admin.workspace.capacity.enabled"
                      : "admin.workspace.capacity.disabled",
                  });
          return (
            <p key={o.key}>
              {name} · {term} · {intl.formatMessage({ id: status })}
            </p>
          );
        }
        return (
          <p key={o.key}>
            {intl.formatMessage(
              { id: "admin.workspace.capacity.summary" },
              {
                name,
                used: number(o.value),
                reserved: number(o.reserved),
                limit:
                  o.mode === "UNLIMITED"
                    ? intl.formatMessage({ id: "admin.workspace.capacity.unlimited" })
                    : number(o.limit),
                status: intl.formatMessage({ id: status }),
                time: o.observedAt
                  ? intl.formatDate(o.observedAt) + " " + intl.formatTime(o.observedAt)
                  : unknown,
              },
            )}
          </p>
        );
      })}
    </div>
  );
}

type Acceptance = {
  organizationUpdate: {
    organization: { id: string } | null;
    userErrors: Array<{ message: string; code?: string | null }>;
  };
};
const failures: Record<string, string> = {
  REAUTHENTICATION_REQUIRED: "admin.workspace.ownership.reauthenticate",
  STALE_PROPOSAL: "admin.workspace.ownership.stale",
  INVALID_INVITATION: "admin.workspace.ownership.stale",
  LIMIT_EXCEEDED: "admin.workspace.ownership.full",
  UNKNOWN_PROFILE: "admin.workspace.ownership.profileUnavailable",
  INVALID_GAUGE: "admin.workspace.ownership.profileUnavailable",
  VALUE_ABOVE_CEILING: "admin.workspace.ownership.profileUnavailable",
  FORBIDDEN: "admin.workspace.ownership.denied",
};
export function OwnershipOffers({ organization }: { organization?: { id: string; name: string } }) {
  const intl = useIntl();
  const client = useApolloClient();
  const { data, error } = useQuery<{ ownershipOffers: ApiOwnershipOffer[] }>(
    OWNERSHIP_OFFERS_QUERY,
    { fetchPolicy: "network-only" },
  );
  const [apply] = useMutation<Acceptance>(ACCEPT_OWNERSHIP_MUTATION, { refetchQueries: [] });
  const { createOrganization } = useCreateOrganization();
  const keyFor = useCommandKeys();
  const pending = useRef(false);
  const [busy, setBusy] = useState<string>();
  const [completed, setCompleted] = useState<string[]>([]);
  const [notice, setNotice] = useState<{ type: "error" | "success" | "warning"; id: string }>();
  async function confirm(o: ApiOwnershipOffer) {
    if (pending.current) {
      return;
    }
    pending.current = true;
    setBusy(o.id);
    setNotice(undefined);
    const key = keyFor(o.id);
    try {
      const result = organization
        ? (
            await apply({
              variables: {
                id: organization.id,
                input: { proposalId: o.id, commandKey: key.commandKey },
              },
            })
          ).data?.organizationUpdate
        : await createOrganization({
            name: o.handle,
            displayName: o.displayName,
            invitationId: o.id,
            commandKey: key.commandKey,
          });
      if (!result || (!result.organization && !result.userErrors.length)) {
        throw Error("Missing acceptance result");
      }
      key.settle();
      if (result.userErrors.length) {
        const code = result.userErrors[0]?.code;
        setNotice({
          type: "error",
          id: failures[code ?? ""] ?? "admin.workspace.ownership.failed",
        });
        return;
      }
      setCompleted((ids) => [...ids, o.id]);
      setNotice({ type: "success", id: "admin.workspace.ownership.accepted" });
      try {
        await client.refetchQueries({
          include: organization
            ? [OWNERSHIP_OFFERS_QUERY, ORGANIZATION_QUERY, ORGANIZATION_MEMBERS_QUERY]
            : [OWNERSHIP_OFFERS_QUERY, ORGANIZATIONS_QUERY],
        });
      } catch {
        setNotice({ type: "warning", id: "admin.workspace.ownership.refreshFailed" });
      }
    } catch {
      setNotice({ type: "error", id: "admin.workspace.ownership.unknownAcceptance" });
    } finally {
      pending.current = false;
      setBusy(undefined);
    }
  }
  const offers =
    data?.ownershipOffers.filter(
      (o) =>
        !completed.includes(o.id) &&
        (organization
          ? o.kind === "TRANSFER" && o.handle === organization.name
          : o.kind === "INVITATION"),
    ) ?? [];
  if (!notice && !offers.length && !error) {
    return null;
  }
  return (
    <div className="flex flex-col gap-2">
      {notice && (
        <Alert variant={notice.type === "error" ? "destructive" : "default"}>
          {notice.type === "success" ? (
            <LuCircleCheck aria-hidden />
          ) : (
            <LuTriangleAlert aria-hidden />
          )}
          <AlertTitle>{intl.formatMessage({ id: notice.id })}</AlertTitle>
        </Alert>
      )}
      {error && (
        <Alert>
          <LuTriangleAlert aria-hidden />
          <AlertTitle>
            {intl.formatMessage({ id: "admin.workspace.ownership.loadFailed" })}
          </AlertTitle>
        </Alert>
      )}
      {offers.map((o) => (
        <div
          key={o.id}
          className="flex items-center justify-between gap-4 rounded-lg border bg-card px-4 py-3 text-sm"
        >
          <p className="m-0">
            <span className="font-medium">
              {o.displayName} · {o.handle}
            </span>{" "}
            {organization && (
              <span className="text-muted-foreground">
                {intl.formatMessage({ id: "admin.workspace.ownership.reauthenticate" })}
              </span>
            )}
          </p>
          <Button
            variant="outline"
            size="sm"
            type="button"
            disabled={!!busy}
            loading={busy === o.id}
            onClick={() => void confirm(o)}
          >
            {intl.formatMessage({ id: "admin.workspace.ownership.accept" })}
          </Button>
        </div>
      ))}
    </div>
  );
}
