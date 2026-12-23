import { isUniqueViolation } from "@zaytra/service-runtime";
import { BaseScript } from "../../../kernel/BaseScript.js";
import type { UserError } from "../../../kernel/BaseScript.js";
import {
  CdnDeliveryService,
  normalizeConfiguration,
  normalizeRoutingRule,
} from "../../../infrastructure/cdn/index.js";
import type { CdnConfigurationUpdateInput } from "../../../repositories/CdnConfigurationRepository.js";
import type {
  CdnRoutingRuleInput,
  CdnRoutingRuleUpdateInput,
} from "../../../repositories/CdnRoutingRuleRepository.js";
import type { CdnConfiguration, CdnRoutingRule } from "../../../repositories/models/index.js";

export class CdnConfigurationReadScript extends BaseScript<
  { readonly id: string; readonly routingRuleIds: readonly string[] },
  { readonly exists: boolean; readonly foreignRoutingRuleIds: readonly string[] }
> {
  protected async execute(params: {
    readonly id: string;
    readonly routingRuleIds: readonly string[];
  }) {
    const assetGroup = await this.repository.assetGroup.findByOwner("project", this.projectId);
    if (!assetGroup) {
      return { exists: false, foreignRoutingRuleIds: params.routingRuleIds };
    }
    const rules = await this.repository.cdnRoutingRule.findByIds(
      assetGroup.id,
      params.routingRuleIds,
    );
    const ownedIds = new Set(
      rules.filter((rule) => rule.cdnConfigurationId === params.id).map((rule) => rule.id),
    );
    return {
      exists: (await this.repository.cdnConfiguration.findById(assetGroup.id, params.id)) !== null,
      foreignRoutingRuleIds: params.routingRuleIds.filter((id) => !ownedIds.has(id)),
    };
  }
  protected handleError(error: unknown): never {
    throw error;
  }
}

export class CdnConfigurationFieldsScript extends BaseScript<
  { readonly id: string; readonly changes: CdnConfigurationUpdateInput },
  { configuration: CdnConfiguration | null; userErrors: UserError[] }
> {
  protected async execute(params: {
    readonly id: string;
    readonly changes: CdnConfigurationUpdateInput;
  }) {
    const assetGroup = await this.getOrCreateProjectAssetGroup();
    const existing = await this.repository.cdnConfiguration.findById(assetGroup.id, params.id);
    if (!existing) {
      return notFoundConfiguration();
    }
    const { values: changes, userErrors } = normalizeConfiguration(params.changes);
    if (userErrors.length) {
      return { configuration: null, userErrors };
    }
    const errors = new CdnDeliveryService().validateConfiguration({
      ...existing,
      ...changes,
    });
    if (errors.length) {
      return { configuration: null, userErrors: errors };
    }
    return {
      configuration: await this.repository.cdnConfiguration.update(
        assetGroup.id,
        params.id,
        changes,
      ),
      userErrors: [],
    };
  }
  protected handleError(error: unknown) {
    if (isUniqueViolation(error)) {
      return { configuration: null, userErrors: [nameTaken()] };
    }
    throw error;
  }
}

export class CdnConfigurationSetDefaultScript extends BaseScript<
  { readonly id: string },
  { configuration: CdnConfiguration | null; userErrors: UserError[] }
> {
  protected async execute(params: { readonly id: string }) {
    const assetGroup = await this.getOrCreateProjectAssetGroup();
    const configuration = await this.repository.cdnConfiguration.setDefault(
      assetGroup.id,
      params.id,
    );
    return configuration ? { configuration, userErrors: [] } : notFoundConfiguration();
  }
  protected handleError(error: unknown): never {
    throw error;
  }
}

export class CdnRoutingRuleCreateScript extends BaseScript<
  {
    readonly cdnConfigurationId: string;
    readonly params: Omit<CdnRoutingRuleInput, "cdnConfigurationId">;
  },
  { routingRule: CdnRoutingRule | null; userErrors: UserError[] }
> {
  protected async execute(input: {
    readonly cdnConfigurationId: string;
    readonly params: Omit<CdnRoutingRuleInput, "cdnConfigurationId">;
  }) {
    const { values, userErrors } = normalizeRoutingRule({
      ...input.params,
      name: input.params.name ?? "",
    });
    if (userErrors.length) {
      return { routingRule: null, userErrors };
    }
    const assetGroup = await this.getOrCreateProjectAssetGroup();
    const routingRule = await this.repository.cdnRoutingRule.create(assetGroup.id, {
      ...values,
      cdnConfigurationId: input.cdnConfigurationId,
    });
    return { routingRule, userErrors: routingRule ? [] : [nameTaken()] };
  }
  protected handleError(error: unknown): never {
    throw error;
  }
}

export class CdnRoutingRuleUpdateScript extends BaseScript<
  { readonly id: string; readonly changes: CdnRoutingRuleUpdateInput },
  { routingRule: CdnRoutingRule | null; userErrors: UserError[] }
> {
  protected async execute(input: {
    readonly id: string;
    readonly changes: CdnRoutingRuleUpdateInput;
  }) {
    const { values: changes, userErrors } = normalizeRoutingRule(input.changes);
    if (userErrors.length) {
      return { routingRule: null, userErrors };
    }
    const assetGroup = await this.getOrCreateProjectAssetGroup();
    const routingRule = await this.repository.cdnRoutingRule.update(
      assetGroup.id,
      input.id,
      changes,
    );
    return routingRule
      ? { routingRule, userErrors: [] }
      : {
          routingRule: null,
          userErrors: [{ message: "CDN routing rule not found", code: "NOT_FOUND" }],
        };
  }
  protected handleError(error: unknown) {
    if (isUniqueViolation(error)) {
      return { routingRule: null, userErrors: [nameTaken()] };
    }
    throw error;
  }
}

export class CdnRoutingRuleDeleteScript extends BaseScript<
  { readonly id: string },
  { deletedRoutingRuleId: string | null; userErrors: UserError[] }
> {
  protected async execute(input: { readonly id: string }) {
    const assetGroup = await this.getOrCreateProjectAssetGroup();
    const deleted = await this.repository.cdnRoutingRule.delete(assetGroup.id, input.id);
    return deleted
      ? { deletedRoutingRuleId: input.id, userErrors: [] }
      : {
          deletedRoutingRuleId: null,
          userErrors: [{ message: "CDN routing rule not found", code: "NOT_FOUND" }],
        };
  }
  protected handleError(error: unknown): never {
    throw error;
  }
}

function nameTaken(): UserError {
  return { field: ["name"], code: "ALREADY_EXISTS", message: "This name is already taken" };
}

function notFoundConfiguration() {
  return {
    configuration: null,
    userErrors: [{ message: "CDN configuration not found", code: "NOT_FOUND" }],
  };
}
