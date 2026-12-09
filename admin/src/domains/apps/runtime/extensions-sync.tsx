"use client";

import { gql } from "@apollo/client";
import { useQuery } from "@apollo/client/react";
import { useEffect } from "react";
import type { AdminExtensionDescriptor, AdminSlotName } from "zaytra/admin";
import { usePathParams } from "@/registry/path-params-context";
import { acceptDescriptors } from "./descriptors";

export const ADMIN_EXTENSIONS_QUERY = gql`
  query AdminExtensions {
    adminExtensions {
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

interface AdminExtensionsQueryData {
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
 * is sent only on project pages: `adminExtensions` requires a project, and Apollo passes it as a header
 * based on the same route. The request has no variables, so the Apollo cache does not distinguish projects: for
 * each project the component is remounted and reads descriptors from the network.
 */
export function ExtensionsSync(props: ExtensionsSyncProps) {
  const projectName = usePathParams().getParam("projectName");
  return projectName ? <ProjectExtensionsSync key={projectName} {...props} /> : null;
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
    const { accepted, rejected } = acceptDescriptors(data.adminExtensions.map(toDescriptor));
    for (const { key, reason } of rejected) {
      console.error("[AdminExtensions] Descriptor rejected", { extension: key, reason });
    }
    onDescriptors(accepted);
  }, [data, onDescriptors]);

  return null;
}
