import type { PageInfo } from "@zaytra/drizzle-query";
import { BaseResolver } from "../BaseResolver.js";

export interface ConnectionData {
  edges: Array<{ cursor: string; nodeId: string }>;
  pageInfo: PageInfo;
  totalCount: number;
}

export abstract class BaseConnectionResolver<TInput> extends BaseResolver<TInput, ConnectionData> {
  abstract $preload(): Promise<ConnectionData>;

  protected abstract createNodeResolver(nodeId: string): unknown | Promise<unknown>;

  async edges() {
    const edges = await this.$get("edges");
    return Promise.all(
      edges.map(async ({ cursor, nodeId }) => ({
        cursor,
        node: await this.createNodeResolver(nodeId),
      })),
    );
  }

  pageInfo() {
    return this.$get("pageInfo");
  }

  totalCount() {
    return this.$get("totalCount");
  }
}
