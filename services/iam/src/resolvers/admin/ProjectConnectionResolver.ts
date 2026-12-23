import type {
  ProjectConnectionScope,
  ProjectRelayInput,
} from "../../repositories/project/ProjectRepository.js";
import {
  BaseConnectionResolver,
  type ConnectionData,
} from "./connection/BaseConnectionResolver.js";
import type { ProjectAuthorizationDomain } from "./ProjectResolver.js";

export type ProjectConnectionInput = Pick<
  ProjectRelayInput,
  "first" | "after" | "last" | "before"
> & {
  organizationId: string;
  scope: ProjectConnectionScope;
  authorizationDomain: ProjectAuthorizationDomain;
};

export class ProjectConnectionResolver extends BaseConnectionResolver<ProjectConnectionInput> {
  $preload(): Promise<ConnectionData> {
    const { organizationId, scope } = this.$props;
    const args: ProjectRelayInput = {
      first: this.$props.first,
      after: this.$props.after,
      last: this.$props.last,
      before: this.$props.before,
    };
    return this.$ctx.kernel.repository.project.getConnection(organizationId, scope, args, {
      cache: "no-store",
    });
  }

  protected createNodeResolver(nodeId: string) {
    const resolveProject =
      this.$props.authorizationDomain === "org"
        ? this.resolvers.projectFromOrganization
        : this.resolvers.project;
    return resolveProject({
      id: nodeId,
      organizationId: this.$props.organizationId,
      authorizationDomain: this.$props.authorizationDomain,
    });
  }
}
