import { decodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { IAMType } from "./IAMType.js";
import { mapApplicationConnectionInput } from "./ApplicationConnectionResolver.js";

/** Application realm management query namespace. */
export class ApplicationQueryResolver extends IAMType<Record<string, never>> {
  application(args: { organizationId: string; id: string }) {
    const organizationId = decodeGlobalIdByType(args.organizationId, GlobalIdEntity.Organization);
    const id = decodeGlobalIdByType(args.id, GlobalIdEntity.Application);
    return this.resolvers.application({ id, organizationId });
  }

  applications(args: Parameters<typeof mapApplicationConnectionInput>[1]) {
    const organizationId = decodeGlobalIdByType(
      (args as { organizationId: string }).organizationId,
      GlobalIdEntity.Organization,
    );
    const { organizationId: _organizationId, ...connectionArgs } = args as NonNullable<
      typeof args
    > & { organizationId: string };
    return this.resolvers.applicationConnection(
      mapApplicationConnectionInput(organizationId, connectionArgs),
    );
  }
}
