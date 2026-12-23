import { z } from "zod";
import { projectDomainId } from "./accessScope.js";

/** Only reads accept mixed-case UUIDs. */
export const writeDomain = z
  .string()
  .refine(
    (domain) => domain === "org" || projectDomainId(domain) !== null,
    "Expected org or project:<lowercase uuid>",
  );
