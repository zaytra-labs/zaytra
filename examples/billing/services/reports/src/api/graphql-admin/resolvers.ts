import { adminContextAllows } from "zaytra/context";
import { type ServiceContext } from "zaytra/service";

export default {
  Mutation: {
    async exportOrganizationReport(
      _: unknown,
      { commandKey }: { commandKey: string },
      ctx: ServiceContext,
    ) {
      const claims = ctx.adminContext;
      if (
        !claims?.organizationId ||
        !adminContextAllows(claims, {
          resource: "org.reports",
          domain: "org",
          action: "write",
        })
      )
        throw Error("FORBIDDEN");
      if (!commandKey.trim() || commandKey.length > 200) throw Error("INVALID_INPUT");
      const organizationId = claims.organizationId;
      return ctx.workflows.exportReport!(
        { organizationId, actor: claims.user.id, commandKey },
        {
          idempotency: { source: "client", apiKeyId: "export", clientKey: commandKey },
          queueName: "aggregate_mutations",
          enqueueOptions: { queuePartitionKey: organizationId + ":report:" + organizationId },
        },
      );
    },
  },
};
