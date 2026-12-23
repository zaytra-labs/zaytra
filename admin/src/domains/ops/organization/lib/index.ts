/** A purge cannot be stopped, so an organization being purged accepts no command. */
export function isOrganizationOpen({ lifecycle }: { lifecycle?: string | null }) {
  return lifecycle !== "PURGING" && lifecycle !== "PURGED";
}

/** Ownership moves only while the organization works: not suspended and not being deleted. */
export function canProposeOwner({ effectiveState }: { effectiveState: string }) {
  return effectiveState === "ACTIVE";
}
