import { AdminContextAuthProvider, type BrokerAuthorizeResult } from "@zaytra/service-runtime";
import { getContext } from "../context/index.js";

export class AuthProvider extends AdminContextAuthProvider {
  constructor() {
    super(
      getContext,
      (params) =>
        getContext()
          .kernel.getServices()
          .broker.call("iam.authorizeProtectedResource", params) as Promise<BrokerAuthorizeResult>,
      "projectOrOrganization",
    );
  }
}
