import { parseGlobalId, type GlobalIdType } from "@zaytra/graphql-global-id";

// The shared decoder also accepts raw UUIDs for internal callers. Public fields require a type.
export function organizationGlobalId(value: string, type: GlobalIdType) {
  const decoded = parseGlobalId(value);
  if (decoded.typeName !== type || !decoded.id.trim()) {
    throw new Error("Invalid global ID");
  }
  return decoded.id;
}
