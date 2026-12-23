import { TypeAuthorizationError } from "@zaytra/graphql-resolver";
import {
  ApplicationOAuthClientManagementError,
  OAUTH_CLIENT_RESOURCE,
} from "../../services/ApplicationOAuthClientManagementService.js";

/** The service checks the permission itself; its refusal reaches the client as `FORBIDDEN`. */
export async function readOAuthClients<T>(read: Promise<T>): Promise<T> {
  try {
    return await read;
  } catch (error) {
    if (error instanceof ApplicationOAuthClientManagementError && error.code === "FORBIDDEN") {
      throw new TypeAuthorizationError(OAUTH_CLIENT_RESOURCE, "read");
    }
    throw error;
  }
}
