import { defineGraphQLFilters } from "@zaytra/drizzle-query";
import { fileRelayQuery, fileUsageFilterQuery } from "../../repositories/FileRepository.js";

export default defineGraphQLFilters([
  {
    name: "FileUsage",
    query: fileUsageFilterQuery,
    options: { excludeFields: ["fileId"], fieldTypes: { count: "Int" } },
  },
  {
    name: "File",
    query: fileRelayQuery,
    options: {
      excludeFields: ["projectId", "deletedAt"],
      relationTypes: { usage: "FileUsage" },
    },
  },
]);
