"use client";

import { gql } from "@apollo/client";
import { useQuery } from "@apollo/client/react";
import { useEffect } from "react";
import type { AdminExtensionDescriptor, AdminSlotName } from "zaytra/admin";
import { usePathParams } from "@/registry/path-params-context";
import { scopedDescriptors } from "./descriptors";

export const ADMIN_EXTENSIONS_QUERY = gql`
  query AdminExtensions {
    adminExtensions {
      scope
      key
      owner {
        kind
        code
      }
      module
      installationId
      displayName
      description
      icon {
        url
        alt
      }
      version
      sdkVersionRange
      remote {
        name
        manifestUrl
        contentHash
      }
      locales
      page {
        module
        defaultPath
      }
      navigation {
        id
        label
        path
        order
        domain
      }
      modals {
        id
        module
        requiredScopes
      }
      slots {
        id
        slot
        module
        label
        order
        requiredScopes
        providerCodes
      }
      grantedScopes
    }
  }
`;

type AdminExtensionNode = Omit<AdminExtensionDescriptor, "owner" | "slots"> & {
  owner: { kind: "SERVICE" | "APP"; code: string };
  slots: Array<
    Omit<AdminExtensionDescriptor["slots"][number], "slot" | "label"> & {
      slot: string;
      label: string | null;
    }
  >;
};

export interface AdminExtensionsQueryData {
  adminExtensions: AdminExtensionNode[];
}

/** Maps the `adminExtensions` response to SDK descriptors. `acceptDescriptors` filters out unknown shell slots. */
export function toDescriptor(node: AdminExtensionNode): AdminExtensionDescriptor {
  return {
    ...node,
    owner: { kind: node.owner.kind === "APP" ? "app" : "service", code: node.owner.code },
    slots: node.slots.map(({ label, ...slot }) => ({
      ...slot,
      slot: slot.slot as AdminSlotName,
      ...(label === null ? {} : { label }),
    })),
  };
}

interface ExtensionsSyncProps {
  onDescriptors: (descriptors: readonly AdminExtensionDescriptor[]) => void;
  /** The previous project's descriptors no longer apply: the project changed or the user left its pages. */
  onReset: () => void;
}

/**
 * Loads the current project's extension descriptors and passes the accepted ones to the shell. The request
 * uses the project's selection headers. Workspace views mount their own organization catalog.
 * Changing either part of a project selection remounts this query with a fresh network result.
 */
export function ExtensionsSync(props: ExtensionsSyncProps) {
  const params = usePathParams();
  const projectName = params.getParam("projectName");
  return projectName ? (
    <ProjectExtensionsSync key={params.getParam("orgName") + "/" + projectName} {...props} />
  ) : null;
}

function ProjectExtensionsSync({ onDescriptors, onReset }: ExtensionsSyncProps) {
  const { data } = useQuery<AdminExtensionsQueryData>(ADMIN_EXTENSIONS_QUERY, {
    fetchPolicy: "network-only",
  });

  useEffect(() => onReset, [onReset]);

  useEffect(() => {
    if (!data) {
      return;
    }
    onDescriptors(scopedDescriptors(data.adminExtensions.map(toDescriptor), "project"));
  }, [data, onDescriptors]);

  return null;
}
