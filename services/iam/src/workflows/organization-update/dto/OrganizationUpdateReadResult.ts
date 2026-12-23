import type { UserError } from "@zaytra/service-runtime";

export interface OrganizationUpdateReadResult {
  readonly error?: UserError;
  readonly found: boolean;
  readonly name: string | null;
  readonly displayName: string | null;
  readonly logoId: string | null;
}
