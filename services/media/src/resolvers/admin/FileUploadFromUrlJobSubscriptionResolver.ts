import { decodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { executeGraphql } from "@zaytra/graphql-resolver";
import { GraphQLError, type GraphQLResolveInfo } from "graphql";
import { runWithContext } from "../../context/index.js";
import type { ServiceContext } from "../../context/types.js";
import { AuthProvider } from "../../kernel/Authorizable.js";
import type { UrlUploadJob } from "../../repositories/UrlUploadJobRepository.js";
import { MediaType } from "./MediaType.js";
import { getResolverRegistry } from "./ResolverRegistry.js";

export const fileUploadFromUrlJobActivitySubscription = {
  async subscribe(
    _parent: unknown,
    args: { id: string },
    context: ServiceContext,
  ): Promise<AsyncIterableIterator<UrlUploadJob | null>> {
    const authorize = () =>
      runWithContext(context, async () => {
        if (
          !context.hasProject ||
          !context.hasUser ||
          !(await new AuthProvider().authorize({
            resource: "project.data",
            action: "read",
            organizationId: context.project.organizationId,
            domain: `project:${context.project.id}`,
          }))
        ) {
          throw new GraphQLError("Access denied", { extensions: { code: "FORBIDDEN" } });
        }
      });
    await authorize();
    let jobId: string;
    try {
      jobId = decodeGlobalIdByType(args.id, GlobalIdEntity.FileUploadFromUrlJob);
    } catch {
      return (async function* () {
        yield null;
      })();
    }
    const scope = { organizationId: context.project.organizationId, projectId: context.project.id };
    const source = await context.kernel.urlUploadActivity.subscribe({ ...scope, jobId });
    let stopped = false;
    const finish = async () => {
      stopped = true;
      await source.return?.();
      return { done: true as const, value: undefined };
    };
    return {
      next: async () => {
        if (stopped) {
          return { done: true, value: undefined };
        }
        try {
          const pulse = await source.next();
          if (stopped || pulse.done) {
            return finish();
          }
          await authorize();
          const job = await context.kernel.repository.urlUploadJob.read(scope, jobId);
          if (!job || job.status === "COMPLETED") {
            await finish();
          }
          return { done: false, value: job };
        } catch (error) {
          await finish();
          throw error;
        }
      },
      return: finish,
      throw: async (error: unknown) => {
        await finish();
        throw error;
      },
      [Symbol.asyncIterator](this: AsyncIterableIterator<UrlUploadJob | null>) {
        return this;
      },
    };
  },
  resolve(
    job: UrlUploadJob | null,
    _args: { id: string },
    context: ServiceContext,
    info: GraphQLResolveInfo,
  ) {
    if (!job) {
      return null;
    }
    return runWithContext(context, async () => {
      const value = await getResolverRegistry(context).fileUploadFromUrlJob(job);
      return executeGraphql(info, (query) => MediaType.executor.resolve(value, query));
    });
  },
};
