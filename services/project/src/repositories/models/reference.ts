import { LocaleCode as LocaleCodeEnum, LOCALE_CODES } from "@zaytra/reference-data";
import { projectSchema } from "./schema.js";

export const localeCodeEnum = projectSchema.enum(
  "locale_code",
  LOCALE_CODES as [LocaleCodeEnum, ...LocaleCodeEnum[]],
);

export type LocaleCode = LocaleCodeEnum;

export { LocaleCodeEnum, LOCALE_CODES };
