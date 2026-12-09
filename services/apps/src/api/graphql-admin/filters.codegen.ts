import { defineGraphQLFilters } from "@zaytra/drizzle-query";
import { appRelayQuery } from "../../repositories/app/AppRepository.js";

export default defineGraphQLFilters([
  {
    name: "App",
    query: appRelayQuery,
    options: {
      fieldTypes: {
        code: "String",
        version: "String",
        displayName: "String",
        capabilities: "String",
        status: "String",
        installed: "Boolean",
        updatedAt: "DateTime",
      },
      excludeFields: ["projectId", "installationId"],
    },
  },
]);
