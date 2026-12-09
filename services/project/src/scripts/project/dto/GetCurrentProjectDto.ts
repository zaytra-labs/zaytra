import type { ProjectPayload } from "./shared.js";

export interface GetCurrentProjectParams {
  /** Project name (URL-friendly identifier) */
  name: string;
}

export interface GetCurrentProjectResult extends ProjectPayload {}
