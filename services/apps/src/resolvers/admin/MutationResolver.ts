import { ApolloMutation } from "@zaytra/graphql-resolver";
import { AppsType } from "./AppsType.js";
import { AppInstallationMutationResolver } from "./mutations/AppInstallationMutationResolver.js";

@ApolloMutation
export class MutationResolver extends AppsType<Record<string, never>> {
  appsMutation() {
    return this.resolvers.appInstallationMutation({});
  }
}
