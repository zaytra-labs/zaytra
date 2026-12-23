import type { AdminContextClaims } from "@zaytra/request-context";

/** Admin resolvers read the verified claims of the request; `registerEndpoint` passes them. */
export type ServiceContext = AdminContextClaims;
