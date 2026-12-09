import { createAuthorizationLoader, type AuthorizationLoader } from "./AuthorizationLoader.js";
import type { AdminContextClaims } from "@zaytra/request-context";
import type { Repository } from "../repositories/Repository.js";
import { ProjectLoader } from "./ProjectLoader.js";

/**
 * Aggregates all DataLoaders for the project service.
 * Create one instance per request for proper batching within request scope.
 */
export class Loader {
  /** Authorization loader for batched permission checks */
  public readonly authorization: AuthorizationLoader;
  public readonly project;

  constructor(repository: Repository, adminContext?: AdminContextClaims) {
    this.authorization = createAuthorizationLoader(adminContext);
    this.project = new ProjectLoader(repository, adminContext).project;
  }
}
