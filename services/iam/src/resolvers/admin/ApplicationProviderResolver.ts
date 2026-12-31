import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import type { ApplicationAuthProviderName } from "../../auth/applicationSocialProviders.js";
import { IAMType } from "./IAMType.js";

export interface ApplicationAuthProviderResolverInput {
  applicationId: string;
  provider: ApplicationAuthProviderName;
  supported: true;
  configured: boolean;
  enabled: boolean;
  maskedClientId: string | null;
  scopes: readonly string[];
  callbackUrl: string;
  revision: number;
  updatedAt: string | null;
  updatedBy: string | null;
}

/** Catalog-owned application social provider resolver. */
export class ApplicationAuthProviderResolver extends IAMType<ApplicationAuthProviderResolverInput> {
  applicationId() {
    return encodeGlobalIdByType(this.$props.applicationId, GlobalIdEntity.Application);
  }

  provider() {
    return this.$props.provider.toUpperCase();
  }

  supported() {
    return this.$props.supported;
  }

  configured() {
    return this.$props.configured;
  }

  enabled() {
    return this.$props.enabled;
  }

  maskedClientId() {
    return this.$props.maskedClientId;
  }

  scopes() {
    return this.$props.scopes;
  }

  callbackUrl() {
    return this.$props.callbackUrl;
  }

  revision() {
    return this.$props.revision;
  }

  updatedAt() {
    return this.$props.updatedAt;
  }

  updatedBy() {
    return this.$props.updatedBy
      ? encodeGlobalIdByType(this.$props.updatedBy, GlobalIdEntity.User)
      : null;
  }
}

/** Application social provider mutation payload resolver. */
interface ApplicationAuthProviderPayloadValue {
  provider: ApplicationAuthProviderResolver | null;
  userErrors: readonly unknown[];
}

export class ApplicationAuthProviderPayloadResolver extends IAMType<ApplicationAuthProviderPayloadValue> {
  provider() {
    return this.$props.provider;
  }

  userErrors() {
    return this.$props.userErrors;
  }
}
