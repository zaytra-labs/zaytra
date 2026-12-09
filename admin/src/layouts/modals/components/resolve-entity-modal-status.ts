import type { ModalFrameStatus } from "./modal-state-alerts";

interface IResolveEntityModalStatusInput {
  entity: unknown;
  loading: boolean;
  error?: { message: string } | null;
  /** Revision conflict on save (editing only) */
  conflict?: boolean;
}

/** Frame state from the entity query result; shared by the view and edit shells */
export function resolveEntityModalStatus({
  entity,
  loading,
  error,
  conflict = false,
}: IResolveEntityModalStatusInput): ModalFrameStatus {
  if (entity) {
    return conflict ? "conflict" : "ready";
  }
  if (loading) {
    return "loading";
  }
  return error ? "error" : "notFound";
}
