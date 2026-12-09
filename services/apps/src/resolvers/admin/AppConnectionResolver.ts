import { TypePolicy } from "@zaytra/graphql-resolver";
import type { AppConnectionInput } from "../../repositories/app/AppRepository.js";
import {
  BaseConnectionResolver,
  type ConnectionData,
} from "./connection/BaseConnectionResolver.js";

@TypePolicy<AppConnectionResolver>({
  resource: "project.apps",
  action: "read",
  organizationId: (resolver) => resolver.$ctx.project.organizationId,
  domain: (resolver) => `project:${resolver.$ctx.project.id}`,
})
export class AppConnectionResolver extends BaseConnectionResolver<AppConnectionInput> {
  $preload(): Promise<ConnectionData> {
    return this.$ctx.repository.app.getConnection(
      this.$props,
      this.$ctx.runtimes.list().map(({ definition }) => definition),
    );
  }

  createNodeResolver(appCode: string) {
    return this.resolvers.appDefinition(appCode);
  }
}
