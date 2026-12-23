import type { Installation } from "../../../kernel/Delivery.js";

export type DeliveryResult =
  | { readonly reply: Installation; readonly error?: never }
  | { readonly error: string; readonly reply?: never };
