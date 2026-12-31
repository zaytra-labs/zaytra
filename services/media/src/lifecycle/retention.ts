import { instantParam } from "@zaytra/drizzle-query";
import { sql } from "drizzle-orm";

// Both selection and the locked claim use aliases f (files) and d (state).
export function expiredFile(at: string) {
  const cutoff = instantParam(at);
  return sql`((f.access='PRIVATE' AND (f.expires_at<=${cutoff} OR
      (f.evidence AND f.created_at<${cutoff}-interval '24 hours'))) OR
      (f.origin='DERIVED' AND f.auto_collect))`;
}

export function retainedTrash(at: string) {
  const cutoff = instantParam(at);
  return sql`d.deletion_state='SOFT_DELETED'
    AND (f.deleted_at < ${cutoff} - interval '30 days' OR ${expiredFile(at)})
    AND (d.deletion_error_code IS NULL OR
      (d.deletion_error_code='RETRYABLE' AND d.failed_at < ${cutoff} - interval '6 hours'))`;
}
