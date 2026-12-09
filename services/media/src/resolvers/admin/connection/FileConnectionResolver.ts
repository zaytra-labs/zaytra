import { BaseConnectionResolver, type ConnectionData } from "./BaseConnectionResolver.js";
import { FileAnyResolver } from "../FileResolver.js";
import type { FileRelayInput } from "../../../repositories/FileRepository.js";

/**
 * Connection resolver for files with Relay-style pagination.
 */
export class FileConnectionResolver extends BaseConnectionResolver<FileRelayInput> {
  async $preload(): Promise<ConnectionData> {
    return this.$ctx.kernel.repository.file.getConnection(this.$props);
  }

  protected createNodeResolver(nodeId: string) {
    return this.resolvers.fileAny(nodeId);
  }
}
