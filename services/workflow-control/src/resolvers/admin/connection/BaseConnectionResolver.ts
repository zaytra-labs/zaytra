import type { PageInfo } from "@zaytra/drizzle-query";
import { WorkflowControlType } from "../WorkflowControlType.js";

export interface ConnectionData<TNodeIdentity> {
  edges: Array<{ cursor: string; nodeId: TNodeIdentity }>;
  pageInfo: PageInfo;
  totalCount: number;
}

export abstract class BaseConnectionResolver<TInput, TNodeIdentity> extends WorkflowControlType<
  TInput,
  ConnectionData<TNodeIdentity>
> {
  protected abstract createNodeResolver(identity: TNodeIdentity): unknown | Promise<unknown>;

  async edges() {
    return Promise.all(
      (await this.$get("edges")).map(async (edge) => ({
        cursor: edge.cursor,
        node: await this.createNodeResolver(edge.nodeId),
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
