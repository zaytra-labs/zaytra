import {
  decodeGlobalIdByType,
  encodeGlobalIdByType,
  GlobalIdEntity,
} from "@zaytra/graphql-global-id";

export const platformUserId = (id: string) => encodeGlobalIdByType(id, GlobalIdEntity.User);

export function readPlatformUserId(value: string) {
  const id = decodeGlobalIdByType(value, GlobalIdEntity.User);
  if (!id || id.length > 512 || platformUserId(id) !== value) {
    throw new Error("Invalid platform user ID");
  }
  return id;
}
