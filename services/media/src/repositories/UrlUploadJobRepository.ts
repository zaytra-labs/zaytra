import { buildIdempotencyKey } from "@zaytra/service-runtime";
import { sql } from "drizzle-orm";
import { KernelError, type TransactionManager } from "@zaytra/service-runtime";
import type { Database } from "../infrastructure/db/database.js";
import type { RunScriptContext } from "../kernel/types.js";

export interface UrlUploadItem {
  position: number;
  source_url: string;
  status: "QUEUED" | "PROCESSING" | "SUCCEEDED" | "FAILED";
  file_id: string | null;
  error_code: string | null;
}
export interface UrlUploadJob {
  id: string;
  status: "QUEUED" | "RUNNING" | "COMPLETED";
  admitted: boolean;
  created_at: string;
  finished_at: string | null;
  items: UrlUploadItem[];
}
export class UrlUploadJobRepository {
  constructor(private readonly txManager: TransactionManager<Database>) {}
  private get connection() {
    return this.txManager.getConnection() as Database;
  }
  async create(context: RunScriptContext, id: string, urls: readonly string[], workflowId: string) {
    const inserted = await this.connection
      .execute(sql`INSERT INTO media.url_upload_job (id, organization_id, project_id, admission_workflow_id)
      VALUES (${id}, ${context.organizationId}, ${context.projectId}, ${workflowId}) ON CONFLICT DO NOTHING RETURNING id`);
    const existing = await this.read(context, id);
    if (
      existing?.items?.length &&
      JSON.stringify(existing.items.map((item) => item.source_url)) !== JSON.stringify(urls)
    ) {
      throw new KernelError(
        "This request key has already been used for a different URL list",
        "IDEMPOTENCY_CONFLICT",
      );
    }
    if (!inserted.rows.length) {
      return false;
    }
    for (const [position, url] of urls.entries()) {
      const worker = buildIdempotencyKey("media.fileUploadFromUrlItem", {
        source: "workflow",
        workflowId,
        stepId: "item",
        callId: String(position),
      });
      await this.connection
        .execute(sql`INSERT INTO media.url_upload_item (job_id, organization_id, project_id, position, source_url, worker_id)
        VALUES (${id}, ${context.organizationId}, ${context.projectId}, ${position}, ${url}, ${worker}) ON CONFLICT DO NOTHING`);
    }
    return true;
  }
  async markAdmitted(context: RunScriptContext, id: string) {
    await this.connection.execute(sql`UPDATE media.url_upload_job SET admitted = true
      WHERE id = ${id} AND organization_id = ${context.organizationId} AND project_id = ${context.projectId}`);
  }
  async read(context: RunScriptContext, id: string): Promise<UrlUploadJob | null> {
    // A single SQL snapshot: a terminal job is never returned with stale items.
    const { rows } = await this.connection.execute<UrlUploadJob & Record<string, unknown>>(sql`
      SELECT j.id, j.status, j.admitted, j.created_at::text, j.finished_at::text,
        (SELECT json_agg(json_build_object('position', i.position, 'source_url', i.source_url,
          'status', i.status, 'file_id', i.file_id, 'error_code', i.error_code) ORDER BY i.position)
         FROM media.url_upload_item i WHERE i.job_id = j.id) AS items
      FROM media.url_upload_job j WHERE j.id = ${id} AND j.organization_id = ${context.organizationId} AND j.project_id = ${context.projectId}`);
    return rows[0] ?? null;
  }
  /** Only a closed owner can retire incomplete jobs. Status checks run outside SQL locks. */
  async closingJobs(projectId: string, organizationId: string) {
    return (
      await this.connection.execute<{
        id: string;
        admitted: boolean;
        admission_workflow_id: string;
        workers: string[];
        queued: string[];
      }>(
        sql`SELECT j.id,j.admitted,j.admission_workflow_id,
        ARRAY(SELECT worker_id FROM media.url_upload_item i WHERE i.job_id=j.id AND i.status IN ('QUEUED','PROCESSING') ORDER BY position) AS workers,
        ARRAY(SELECT worker_id FROM media.url_upload_item i WHERE i.job_id=j.id AND i.status='QUEUED') AS queued
      FROM media.url_upload_job j WHERE project_id=${projectId} AND organization_id=${organizationId}
      AND (status<>'COMPLETED' OR NOT admitted) ORDER BY j.id LIMIT 20`,
      )
    ).rows;
  }

  async retireClosedJob(id: string, groupId: string, workers: string[], queued: string[]) {
    await this.txManager.run(async () => {
      // State updates acquire this same lock before they can start processing.
      await this.connection.execute(
        sql`SELECT id FROM media.url_upload_job WHERE id=${id} FOR UPDATE`,
      );
      await this.connection
        .execute(sql`DELETE FROM media.url_upload_job j USING media.asset_groups g
        WHERE j.id=${id} AND g.id=${groupId} AND g.closing AND g.owner_type='project'
        AND j.project_id::text=g.owner_id AND j.organization_id=g.organization_id
        AND NOT EXISTS (SELECT FROM media.url_upload_item i WHERE i.job_id=j.id AND i.status='PROCESSING'
          AND i.worker_id IN (SELECT jsonb_array_elements_text(${JSON.stringify(queued)}::jsonb)))
        AND ARRAY(SELECT worker_id FROM media.url_upload_item i WHERE i.job_id=j.id
          AND i.status IN ('QUEUED','PROCESSING') ORDER BY position)=ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(workers)}::jsonb))`);
    });
  }

  async updateItem(
    context: RunScriptContext,
    jobId: string,
    position: number,
    status: UrlUploadItem["status"],
    fileId: string | null,
    errorCode: string | null,
    workerId: string,
  ) {
    // Serialize the finalization of different items of the same job.
    const locked = await this.connection.execute(sql`SELECT id FROM media.url_upload_job
      WHERE id = ${jobId} AND organization_id = ${context.organizationId} AND project_id = ${context.projectId} FOR UPDATE`);
    if (!locked.rows.length) {
      throw new Error("URL_UPLOAD_JOB_NOT_FOUND");
    }
    await this.connection
      .execute(sql`UPDATE media.url_upload_item SET worker_id=${workerId},status = ${status}, file_id = ${fileId}, error_code = ${errorCode}
      WHERE job_id = ${jobId} AND position = ${position} AND status NOT IN ('SUCCEEDED', 'FAILED')`);
    await this.connection.execute(sql`UPDATE media.url_upload_job SET
      status = CASE WHEN EXISTS (SELECT 1 FROM media.url_upload_item WHERE job_id = ${jobId} AND status IN ('QUEUED', 'PROCESSING')) THEN 'RUNNING' ELSE 'COMPLETED' END,
      finished_at = CASE WHEN EXISTS (SELECT 1 FROM media.url_upload_item WHERE job_id = ${jobId} AND status IN ('QUEUED', 'PROCESSING')) THEN NULL ELSE now() END
      WHERE id = ${jobId}`);
  }
}
