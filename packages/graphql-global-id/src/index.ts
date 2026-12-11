export {
  GLOBAL_ID_NAMESPACE,
  GLOBAL_ID_PATTERN,
  GlobalIdEntity,
  composeGlobalId,
  decodeGlobalId,
  encodeGlobalId,
  isGlobalIdType,
  parseGlobalId,
  registerGlobalIdTypes,
  type GlobalId,
  type GlobalIdType,
  type GlobalIdTypeRegistry,
} from "./core";

export { decodeGlobalIdByType, encodeGlobalIdByType } from "./idCodec";
export { IsGlobalId, IsGlobalIdArray } from "./validators";
