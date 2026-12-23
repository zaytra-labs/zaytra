import { GlobalIdEntity, parseGlobalId } from "@zaytra/graphql-global-id";
import { z } from "zod";

const tenantId = z.uuid();

/** Both tenant keys in the public project API are typed global IDs with a UUID payload. */
export function decodeProjectArgument(
  value: string,
  expected: GlobalIdEntity.Project | GlobalIdEntity.Organization,
) {
  try {
    const { typeName, id } = parseGlobalId(value);
    return typeName === expected && tenantId.safeParse(id).success ? id.toLowerCase() : null;
  } catch {
    return null;
  }
}
