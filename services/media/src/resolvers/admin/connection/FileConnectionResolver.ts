import { InvalidCursorError, QueryBuilderError } from "@zaytra/drizzle-query";
import { GraphQLError } from "graphql";
import { BaseConnectionResolver, type ConnectionData } from "./BaseConnectionResolver.js";
import type { FileRelayInput } from "../../../repositories/FileRepository.js";

/**
 * Connection resolver for files with Relay-style pagination.
 */
export class FileConnectionResolver extends BaseConnectionResolver<FileRelayInput> {
  async $preload(): Promise<ConnectionData> {
    try {
      return await this.$ctx.kernel.repository.file.getConnection(this.$props);
    } catch (error) {
      if (error instanceof InvalidCursorError || error instanceof QueryBuilderError) {
        throw new GraphQLError(error.message, { extensions: { code: "BAD_USER_INPUT" } });
      }
      throw error;
    }
  }

  protected createNodeResolver(nodeId: string) {
    return this.resolvers.fileAny(nodeId);
  }
}
