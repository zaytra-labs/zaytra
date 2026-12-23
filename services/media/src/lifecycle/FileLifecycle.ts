import type { Repository } from "../repositories/Repository.js";

/** Every caller checks its own owner and retention policy while holding the same
 * file lock. The transition itself has one set of reference and state rules. */
export async function moveToTrash(repo: Repository, fileId: string, permanent: boolean) {
  if (!repo.txManager.isInTransaction()) {
    throw new Error("Missing file lifecycle transaction");
  }
  await repo.file.lockById(fileId);
  const state = await repo.fileDeletionState.findByFileId(fileId);
  if (!state) {
    throw new Error("MEDIA_MISSING_LIFECYCLE");
  }
  if (state.deletionState === "DELETING") {
    return {
      ok: false,
      code: "FILE_BEING_DELETED",
      message: "File is currently being deleted",
    } as const;
  }
  if (permanent && state.deletionErrorCode === "FATAL") {
    return {
      ok: false,
      code: "DELETION_BLOCKED",
      message: "Clear the deletion error before retrying",
    } as const;
  }
  // A file that is already in the trash stays there: repeating a soft deletion changes nothing.
  const repeated = !permanent && state.deletionState === "SOFT_DELETED";
  const uses = repeated ? [] : await repo.fileBackRef.activeUsage(fileId);
  if (uses.length) {
    const totalCount = uses.reduce((sum, use) => sum + use.count, 0);
    const byEntity = uses.map(({ kind, count }) => ({ entityType: kind, count }));
    return {
      ok: false,
      code: "FILE_IN_USE",
      message: `Active references: ${totalCount} (${uses.map((u) => u.kind + " " + u.count).join(", ")})`,
      usage: { totalCount, byEntity },
    } as const;
  }
  const changed = state.deletionState === "ACTIVE";
  if (changed) {
    if (!(await repo.fileDeletionState.softDeleteIfEligible(fileId))) {
      throw new Error("MEDIA_LIFECYCLE_CONFLICT");
    }
    await repo.file.softDelete(fileId);
  }
  return { ok: true, changed, generation: state.generation } as const;
}
