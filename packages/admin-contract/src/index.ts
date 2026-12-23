/**
 * Admin extension contract: the module description (the client's `extension.ts`, the `admin` field of the App manifest,
 * the service's `contributions.adminUi`) and the descriptor that the shell receives via the
 * `adminExtensions` query. The schemas are checked by the CLI at build time and by the backend at load time; the shell uses
 * only the types. The contract contents, slots and shared singletons are the public API of `zaytra/admin`.
 */
export * from "./descriptor.js";
export * from "./schema.js";
export * from "./shared.js";
export * from "./password.js";
