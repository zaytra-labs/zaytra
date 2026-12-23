export type TargetStatus =
  | { status: "active" | "pending" | "purging"; provision: string | null }
  | { status: "closed"; activated: boolean; provision: string | null }
  | { status: "missing" | "invalidProject" | "unavailable" };
