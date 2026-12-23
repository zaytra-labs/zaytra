/** Only registered route parameters may select a realm. Ownership comes from IAM. */
export type RealmLocator =
  { kind: "platform"; mode?: "OPERATOR" } | { kind: "application"; applicationId: string };

export type AuthRealm =
  | Readonly<{ kind: "platform"; mode?: "OPERATOR"; id: string }>
  | Readonly<{ kind: "application"; id: string; applicationId: string; organizationId: string }>;

export type ApplicationRealm = Extract<AuthRealm, { kind: "application" }>;
export type PlatformRealm = Extract<AuthRealm, { kind: "platform"; mode?: "OPERATOR" }>;

export function realmBasePath(realm: RealmLocator): string {
  if (realm.kind !== "platform") {
    return `/auth/applications/${realm.applicationId}`;
  }
  return realm.mode === "OPERATOR" ? "/auth/ops" : "/auth/platform";
}

export function realmCookiePrefix(realm: AuthRealm): string {
  if (realm.kind === "platform" && realm.mode === "OPERATOR") {
    return "zaytra_ops_" + realm.id;
  }
  return `zaytra_${realm.kind}_${realm.id}`;
}

export function assertApplicationId(applicationId: string): void {
  if (typeof applicationId !== "string" || !applicationId.trim()) {
    throw new Error("Application ID is required for application scope");
  }
}
