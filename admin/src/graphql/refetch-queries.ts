import { Kind, type DocumentNode, type SelectionSetNode } from "graphql";
import type { ApolloClient } from "@apollo/client";

const AUTO_REFETCH_EXCLUDED_QUERIES = new Set([
  // The shared context is refreshed explicitly by the relevant flows.
  "CurrentUser",
  "CurrentProject",
  "Organization",
  "OrganizationBasic",
  "NotificationTemplatePreview",
]);

// An operation name and a response key are both chosen by the caller. Match the
// actual root fields, including those introduced by root-level fragments.
export function rootFields(document: DocumentNode) {
  const fields = new Map<string, string>();
  const fragments = new Map<string, SelectionSetNode>();
  const seen = new Set<string>();
  for (const def of document.definitions) {
    if (def.kind === Kind.FRAGMENT_DEFINITION) {
      fragments.set(def.name.value, def.selectionSet);
    }
  }
  function collect(set: SelectionSetNode) {
    for (const item of set.selections) {
      if (item.kind === Kind.FIELD) {
        fields.set(item.alias?.value ?? item.name.value, item.name.value);
      } else if (item.kind === Kind.INLINE_FRAGMENT) {
        collect(item.selectionSet);
      } else if (!seen.has(item.name.value)) {
        seen.add(item.name.value);
        const fragment = fragments.get(item.name.value);
        if (fragment) {
          collect(fragment);
        }
      }
    }
  }
  for (const def of document.definitions) {
    if (def.kind === Kind.OPERATION_DEFINITION) {
      collect(def.selectionSet);
    }
  }
  return fields;
}

/** Names of active screen queries that need a refetch after a regular mutation. */
export function getRefetchQueries(
  client: ApolloClient,
  data: unknown,
  currentProjectName: string | null,
  mutation?: DocumentNode,
): string[] {
  // The project editor replaces the page after a rename. Until then the URL still
  // supplies the previous x-project-name to every active query.
  const roots = mutation ? rootFields(mutation) : new Map([["projectUpdate", "projectUpdate"]]);
  for (const [key, field] of roots) {
    if (field !== "projectUpdate") {
      continue;
    }
    const updatedName = (
      data as Record<string, { project?: { name?: string } | null } | null> | null
    )?.[key]?.project?.name;
    if (currentProjectName && updatedName && updatedName !== currentProjectName) {
      return [];
    }
  }

  const names = Array.from(client.getObservableQueries("active"))
    .filter(
      (query) =>
        !query.options?.query ||
        !Array.from(rootFields(query.options.query).values()).some((field) =>
          ["currentUser", "notificationPreview"].includes(field),
        ),
    )
    .map((query) => query.queryName)
    .filter(
      (name): name is string =>
        typeof name === "string" && !AUTO_REFETCH_EXCLUDED_QUERIES.has(name),
    );

  return [...new Set(names)];
}
