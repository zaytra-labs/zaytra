import type { AppInstallationStatus, AppServingPurpose } from "@zaytra/app-sdk";

/**
 * Installation statuses per purpose. Which capability operations a purpose may call is defined
 * by the capability contract of its owner (see AppCapabilityContracts). New work needs ACTIVE. Accepted work keeps being served while
 * the installation is updated (the accepted manifest and bindings stay in force, also after
 * UPDATE_FAILED) and while a stop protocol checks obligations; SUSPENDED and UNINSTALLED are
 * reached only after that protocol found none, so they serve nothing. Configuration repair runs in
 * the states that may need it, including update revalidation, and never admits new work.
 */
const STATUSES: Readonly<Record<AppServingPurpose, readonly AppInstallationStatus[]>> = {
  ADMISSION: ["ACTIVE"],
  SERVICING: ["ACTIVE", "UPDATING", "UPDATE_FAILED", "SUSPENDING", "UNINSTALLING"],
  CONFIGURATION: ["ACTIVE", "SUSPENDED", "UPDATING", "UPDATE_FAILED"],
};

export function servingStatuses(purpose: AppServingPurpose = "ADMISSION") {
  return STATUSES[purpose];
}

/**
 * Route listing for CONFIGURATION answers whether the installation has an accepted binding for an
 * operation (revalidation), even while bindings of a suspended installation are disabled.
 */
export function listsInactiveBindings(purpose: AppServingPurpose): boolean {
  return purpose === "CONFIGURATION";
}
