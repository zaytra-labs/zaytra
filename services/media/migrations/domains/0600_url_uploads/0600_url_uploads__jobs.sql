-- Up Migration
CREATE TABLE media.url_upload_job (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL,
  project_id uuid NOT NULL,
  admission_workflow_id text NOT NULL,
  admitted boolean NOT NULL DEFAULT false,
  activity_revision integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED', 'RUNNING', 'COMPLETED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  UNIQUE (organization_id, project_id, id)
);
CREATE INDEX url_upload_job_project_idx ON media.url_upload_job (project_id, created_at);
CREATE TABLE media.url_upload_item (
  job_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  project_id uuid NOT NULL,
  position integer NOT NULL CHECK (position BETWEEN 0 AND 19),
  worker_id text NOT NULL,
  source_url text NOT NULL,
  status text NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED', 'PROCESSING', 'SUCCEEDED', 'FAILED')),
  file_id uuid REFERENCES media.files(id) ON DELETE SET NULL,
  error_code text,
  PRIMARY KEY (job_id, position),
  FOREIGN KEY (organization_id, project_id, job_id) REFERENCES media.url_upload_job (organization_id, project_id, id) ON DELETE CASCADE
);
