import type { UserError } from "@zaytra/service-runtime";
import type { LocaleCode } from "../../../repositories/models/index.js";

export interface LocaleUpdatePayload {
  success: boolean;
  userErrors: UserError[];
}

export interface LocaleSetDefaultParams {
  projectId: string;
  locale: LocaleCode;
}

export type LocaleSetDefaultResult = LocaleUpdatePayload;

export interface LocaleCreateParams {
  projectId: string;
  code: LocaleCode;
  isActive: boolean;
}

export interface LocaleCreateResult {
  locale: { code: LocaleCode; isActive: boolean } | null;
  userErrors: UserError[];
}

export interface LocaleDeleteParams {
  projectId: string;
  code: LocaleCode;
}

export interface LocaleDeleteResult {
  deletedLocaleCode: LocaleCode | null;
  userErrors: UserError[];
}
