import { normalizeConditions } from "./routingConditions.js";
import { validConfig, validOverrides } from "./transformSchema.js";
import type {
  CdnConfiguration,
  CdnRoutingConditions,
  CdnRoutingRule,
  File,
} from "../../repositories/models/index.js";

import {
  cdnAdapterRegistry,
  type CdnAdapterContext,
  type CdnAdapterRegistry,
  type CdnNormalizedTransform,
} from "./CdnAdapterRegistry.js";

export interface ImageTransformOptions {
  fit?: string | null;
  gravity?: string | null;
  maxHeight?: number | null;
  maxWidth?: number | null;
  preferredContentType?: string | null;
  scale?: number | null;
  quality?: number | null;
}

export interface CdnDeliveryOptions {
  configurationId?: string | null;
  country?: string | null;
  transform?: ImageTransformOptions | null;
}

export interface CdnDeliveryError {
  code: string;
  message: string;
  field?: string[];
}

export interface CdnDeliveryResult {
  url: string;
  /** A private object has no public address. */
  originUrl: string | null;
  configuration: CdnConfiguration | null;
  routingRule: CdnRoutingRule | null;
  fallback: boolean;
  userErrors: CdnDeliveryError[];
}

const PRIVATE_URL_TTL_SECONDS = 300;

const PLACEHOLDERS =
  /\{(baseUrl|pathPrefix|objectPath|width|height|fit|gravity|scale|format|quality|query)\}/g;

export class CdnDeliveryService {
  constructor(private readonly adapters: CdnAdapterRegistry = cdnAdapterRegistry) {}

  async resolve(
    file: File,
    data: {
      objectPath?: string;
      rules: CdnRoutingRule[];
      configurations: CdnConfiguration[];
      /** Signs a temporary URL of the storage object that forbids public caching. */
      sign?: (ttlSeconds: number) => Promise<string>;
    },
    options: CdnDeliveryOptions = {},
  ): Promise<CdnDeliveryResult> {
    if (file.access !== "PUBLIC") {
      return this.resolvePrivate(file, data.sign);
    }
    if (!file.url) {
      throw new Error("Media origin unavailable");
    }
    const originUrl = file.url;
    if (!data.objectPath) {
      return {
        url: originUrl,
        originUrl,
        configuration: null,
        routingRule: null,
        fallback: true,
        userErrors: [],
      };
    }

    const selection = this.selectConfiguration(file, options, data.rules, data.configurations);
    if (!selection.configuration) {
      return {
        url: originUrl,
        originUrl,
        configuration: null,
        routingRule: selection.routingRule,
        fallback: true,
        userErrors: selection.userErrors,
      };
    }

    const errors = this.validateConfiguration(selection.configuration);
    if (!validOverrides(selection.routingRule?.transformOverrides ?? {})) {
      errors.push(invalidConfig());
    }
    if (errors.length) {
      return {
        url: originUrl,
        originUrl,
        configuration: selection.configuration,
        routingRule: selection.routingRule,
        fallback: true,
        userErrors: errors,
      };
    }
    const values = this.mergeTransformValues(
      selection.configuration,
      selection.routingRule,
      options.transform,
    );
    const transformErrors = this.validateTransformValues(selection.configuration, values);
    if (transformErrors.length > 0) {
      return {
        url: originUrl,
        originUrl,
        configuration: selection.configuration,
        routingRule: selection.routingRule,
        fallback: true,
        userErrors: [...selection.userErrors, ...transformErrors],
      };
    }
    const candidateUrl = this.buildUrl(selection.configuration, data.objectPath, values);
    const adapted = await this.applyAdapters({
      configuration: selection.configuration,
      routingRule: selection.routingRule,
      objectPath: data.objectPath,
      transform: values,
      url: candidateUrl,
    });
    const userErrors = [...selection.userErrors, ...adapted.userErrors];

    return {
      url: userErrors.length > 0 ? originUrl : adapted.url,
      originUrl,
      configuration: selection.configuration,
      routingRule: selection.routingRule,
      fallback: userErrors.length > 0,
      userErrors,
    };
  }

  private async resolvePrivate(
    file: File,
    sign?: (ttlSeconds: number) => Promise<string>,
  ): Promise<CdnDeliveryResult> {
    const remaining = file.expiresAt
      ? Math.floor((Date.parse(file.expiresAt) - Date.now()) / 1000)
      : Infinity;
    const ttl = Math.min(PRIVATE_URL_TTL_SECONDS, remaining);
    if (!sign || !(ttl > 0)) {
      throw new Error("Media origin unavailable");
    }
    return {
      url: await sign(ttl),
      originUrl: null,
      configuration: null,
      routingRule: null,
      fallback: false,
      userErrors: [],
    };
  }

  async preview(
    configuration: CdnConfiguration,
    objectPath: string,
    transform?: ImageTransformOptions | null,
  ): Promise<CdnDeliveryResult> {
    const userErrors = this.validateConfiguration(configuration);
    if (userErrors.length) {
      return {
        url: objectPath,
        originUrl: objectPath,
        configuration,
        routingRule: null,
        fallback: true,
        userErrors,
      };
    }
    const values = this.mergeTransformValues(configuration, null, transform);
    userErrors.push(...this.validateTransformValues(configuration, values));
    if (userErrors.length) {
      return {
        url: objectPath,
        originUrl: objectPath,
        configuration,
        routingRule: null,
        fallback: true,
        userErrors,
      };
    }
    const candidateUrl = this.buildUrl(configuration, objectPath, values);
    const adapted = await this.applyAdapters({
      configuration,
      routingRule: null,
      objectPath,
      transform: values,
      url: candidateUrl,
    });
    userErrors.push(...adapted.userErrors);
    return {
      url: userErrors.length ? objectPath : adapted.url,
      originUrl: objectPath,
      configuration,
      routingRule: null,
      fallback: userErrors.length > 0,
      userErrors,
    };
  }

  validateConfiguration(
    configuration: Pick<
      CdnConfiguration,
      | "baseUrl"
      | "signingMode"
      | "secretRef"
      | "transformStrategy"
      | "urlTemplate"
      | "transformConfig"
    >,
  ): CdnDeliveryError[] {
    const errors: CdnDeliveryError[] = [];
    if (!validConfig(configuration.transformConfig)) {
      errors.push({ field: ["transformConfig"], ...invalidConfig() });
    }
    try {
      const url = new URL(configuration.baseUrl);
      if (!["http:", "https:"].includes(url.protocol)) {
        throw new Error("Unsupported protocol");
      }
    } catch {
      errors.push({
        field: ["baseUrl"],
        code: "INVALID_BASE_URL",
        message: "baseUrl must be an absolute HTTP(S) URL",
      });
    }

    if (configuration.signingMode !== "NONE" && !configuration.secretRef?.trim()) {
      errors.push({
        field: ["secretRef"],
        code: "SECRET_REF_REQUIRED",
        message: "secretRef is required when CDN signing is enabled",
      });
    }

    if (configuration.urlTemplate?.trim() && errors.length === 0) {
      // Reserved characters must not let a value leave its place in the URL.
      const rendered = this.renderTemplate(configuration.urlTemplate, {
        baseUrl: configuration.baseUrl.replace(/\/$/, ""),
        pathPrefix: "media/",
        objectPath: "a%20b/%3Fc%23%40.jpg",
        width: 320,
        height: 240,
        fit: "@/?#",
        gravity: "@/?#",
        scale: 1,
        format: "@/?#",
        quality: 80,
        query: "width=320",
      });
      try {
        const resolved = new URL(rendered);
        if (
          !validPlaceholders(configuration.urlTemplate) ||
          resolved.hash ||
          resolved.username ||
          resolved.password ||
          resolved.origin !== new URL(configuration.baseUrl).origin
        ) {
          throw new Error("Unsafe template");
        }
      } catch {
        errors.push({
          field: ["urlTemplate"],
          code: "INVALID_URL_TEMPLATE",
          message:
            "urlTemplate must contain {objectPath} once, use only supported placeholders and keep the baseUrl origin",
        });
      }
    }

    return errors;
  }

  private selectConfiguration(
    file: File,
    options: CdnDeliveryOptions,
    rules: CdnRoutingRule[],
    configurations: CdnConfiguration[],
  ): {
    configuration: CdnConfiguration | null;
    routingRule: CdnRoutingRule | null;
    userErrors: CdnDeliveryError[];
  } {
    const profiles = configurations.filter(
      (item) => item.assetGroupId === file.assetGroupId && item.enabled,
    );
    if (options.configurationId) {
      const configuration = profiles.find((item) => item.id === options.configurationId) ?? null;
      return {
        configuration,
        routingRule: null,
        userErrors: configuration
          ? []
          : [{ code: "CDN_CONFIGURATION_NOT_FOUND", message: "CDN configuration unavailable" }],
      };
    }
    for (const rule of rules) {
      const conditions = normalizeConditions(rule.conditions);
      if (
        !rule.enabled ||
        rule.assetGroupId !== file.assetGroupId ||
        !conditions ||
        !this.matches(file, conditions, options.country)
      ) {
        continue;
      }
      const configuration = profiles.find((item) => item.id === rule.cdnConfigurationId);
      if (configuration) {
        return { configuration, routingRule: rule, userErrors: [] };
      }
    }
    return {
      configuration: profiles.find((item) => item.isDefault) ?? null,
      routingRule: null,
      userErrors: [],
    };
  }

  private matches(file: File, conditions: CdnRoutingConditions, country?: string | null): boolean {
    const matchesArray = (values: string[] | undefined, value: string | null) =>
      !values?.length || (value !== null && values.includes(value));

    if (!matchesArray(conditions.mediaTypes, file.mediaType)) {
      return false;
    }
    if (!matchesArray(conditions.providers, file.provider)) {
      return false;
    }
    if (!matchesArray(conditions.extensions, file.ext?.toLowerCase() ?? null)) {
      return false;
    }
    if (!matchesArray(conditions.countries, country?.toUpperCase() ?? null)) {
      return false;
    }
    if (conditions.minSizeBytes !== undefined && file.sizeBytes < conditions.minSizeBytes) {
      return false;
    }
    if (conditions.maxSizeBytes !== undefined && file.sizeBytes > conditions.maxSizeBytes) {
      return false;
    }
    if (conditions.mimeTypes?.length) {
      const mimeType = file.mimeType ?? "";
      const matchesMime = conditions.mimeTypes.some((candidate) =>
        candidate.endsWith("/*")
          ? mimeType.startsWith(candidate.slice(0, -1))
          : mimeType === candidate,
      );
      if (!matchesMime) {
        return false;
      }
    }
    return true;
  }

  private mergeTransformValues(
    configuration: CdnConfiguration,
    rule: CdnRoutingRule | null,
    requested?: ImageTransformOptions | null,
  ): CdnNormalizedTransform {
    const configured = configuration.transformConfig as Record<string, unknown>;
    const overrides = (rule?.transformOverrides ?? {}) as Record<string, unknown>;
    const numberValue = (value: unknown): number | undefined =>
      typeof value === "number" && Number.isFinite(value) ? value : undefined;

    let gravity =
      requested?.gravity ??
      (typeof overrides.gravity === "string" ? overrides.gravity : undefined) ??
      (typeof configured.defaultGravity === "string" ? configured.defaultGravity : undefined);

    if (gravity?.toUpperCase() === "AUTO") {
      const allowedGravities = configured.allowedGravities;
      if (Array.isArray(allowedGravities)) {
        const supportsAuto = allowedGravities
          .filter((item): item is string => typeof item === "string")
          .some((item) => item.toUpperCase() === "AUTO");
        if (!supportsAuto) {
          gravity = "CENTER";
        }
      }
    }

    return {
      fit:
        requested?.fit ??
        (typeof overrides.fit === "string" ? overrides.fit : undefined) ??
        (typeof configured.defaultFit === "string" ? configured.defaultFit : undefined),
      gravity,
      height:
        requested?.maxHeight ??
        numberValue(overrides.maxHeight) ??
        numberValue(configured.defaultHeight),
      width:
        requested?.maxWidth ??
        numberValue(overrides.maxWidth) ??
        numberValue(configured.defaultWidth),
      format: (
        requested?.preferredContentType ??
        (typeof overrides.preferredContentType === "string"
          ? overrides.preferredContentType
          : undefined) ??
        (typeof configured.defaultFormat === "string" ? configured.defaultFormat : undefined)
      )
        ?.trim()
        .toLowerCase()
        .replace(/^image\//, ""),
      scale:
        requested?.scale ??
        numberValue(overrides.scale) ??
        numberValue(configured.defaultScale) ??
        1,
      quality:
        numberValue(requested?.quality) ??
        numberValue(overrides.quality) ??
        numberValue(configured.defaultQuality),
    };
  }

  private buildUrl(
    configuration: CdnConfiguration,
    objectPath: string,
    values: CdnNormalizedTransform,
  ): string {
    const base = new URL(configuration.baseUrl);
    const existing = new URLSearchParams(base.search);
    base.search = "";
    base.hash = "";
    const baseUrl = base.toString().replace(/\/$/, "");
    const pathPrefix = configuration.pathPrefix.replace(/^\/+|\/+$/g, "");
    const encodedPath = objectPath.split("/").filter(Boolean).map(encodeURIComponent).join("/");
    const path = [pathPrefix, encodedPath].filter(Boolean).join("/");
    const directUrl = new URL(`${baseUrl}/${path}`);
    directUrl.search = existing.toString();
    if (
      ["composed-options-v1", "bunny-v1"].includes(configuration.transformStrategy.toLowerCase())
    ) {
      const names = configuration.transformConfig.parameterMap as
        Record<string, string> | undefined;
      for (const field of ["width", "height", "quality", "scale", "fit", "gravity", "format"]) {
        directUrl.searchParams.delete(field);
        if (names?.[field]) {
          directUrl.searchParams.delete(names[field]);
        }
      }
      return directUrl.toString();
    }

    const transformConfig = configuration.transformConfig as Record<string, unknown>;
    const configuredMap = transformConfig.parameterMap;
    const parameterMap =
      typeof configuredMap === "object" && configuredMap !== null
        ? (configuredMap as Record<string, unknown>)
        : {};
    const parameterName = (normalizedName: string) => {
      const configuredName = parameterMap[normalizedName];
      return typeof configuredName === "string" && configuredName.trim()
        ? configuredName.trim()
        : normalizedName;
    };

    const parameters = new URLSearchParams();
    if (values.width) {
      parameters.set(parameterName("width"), String(values.width));
    }
    if (values.height) {
      parameters.set(parameterName("height"), String(values.height));
    }
    if (values.fit) {
      parameters.set(parameterName("fit"), mapValue(transformConfig, "fit", values.fit));
    }
    if (values.gravity) {
      parameters.set(
        parameterName("gravity"),
        mapValue(transformConfig, "gravity", values.gravity),
      );
    }
    if (values.scale) {
      parameters.set(parameterName("scale"), String(values.scale));
    }
    if (values.format) {
      parameters.set(parameterName("format"), values.format);
    }
    if (values.quality) {
      parameters.set(parameterName("quality"), String(values.quality));
    }

    if (configuration.urlTemplate?.trim()) {
      const rendered = this.renderTemplate(configuration.urlTemplate, {
        baseUrl,
        pathPrefix: pathPrefix ? `${pathPrefix}/` : "",
        objectPath: encodedPath,
        width: values.width,
        height: values.height,
        fit: values.fit ? mapValue(transformConfig, "fit", values.fit) : undefined,
        gravity: values.gravity ? mapValue(transformConfig, "gravity", values.gravity) : undefined,
        scale: values.scale,
        format: values.format,
        quality: values.quality,
        query: parameters.toString(),
      });
      try {
        const base = new URL(baseUrl);
        const resolved = new URL(rendered);
        if (resolved.origin === base.origin) {
          existing.forEach((value, key) => {
            if (!resolved.searchParams.has(key)) {
              resolved.searchParams.append(key, value);
            }
          });
          return resolved.toString();
        }
      } catch {
        // Invalid templates safely fall back to the canonical CDN URL below.
      }
    }

    parameters.forEach((value, key) => directUrl.searchParams.set(key, value));
    return directUrl.toString();
  }

  private validateTransformValues(
    configuration: CdnConfiguration,
    values: CdnNormalizedTransform,
  ): CdnDeliveryError[] {
    const config = configuration.transformConfig as Record<string, unknown>;
    const errors: CdnDeliveryError[] = [];
    const finiteNumber = (key: string): number | null => {
      const value = config[key];
      return typeof value === "number" && Number.isFinite(value) ? value : null;
    };
    const checkRange = (
      field: string,
      value: number | undefined,
      minKey: string,
      maxKey: string,
    ) => {
      if (value === undefined) {
        return;
      }
      let upper = 16384;
      if (field === "scale") {
        upper = 4;
      }
      if (field === "quality") {
        upper = 100;
      }
      if (!Number.isInteger(value) || value < 1 || value > upper) {
        errors.push({
          field: ["transform", field],
          code: "TRANSFORM_OUT_OF_RANGE",
          message: "Invalid transform range",
        });
        return;
      }
      const min = finiteNumber(minKey);
      const max = finiteNumber(maxKey);
      if ((min !== null && value < min) || (max !== null && value > max)) {
        errors.push({
          field: ["transform", field],
          code: "TRANSFORM_OUT_OF_RANGE",
          message: `${field} is outside the configured range`,
        });
      }
    };
    const checkAllowed = (field: string, value: string | undefined, key: string) => {
      const allowed = config[key];
      if (!value || !Array.isArray(allowed)) {
        return;
      }
      const normalized = allowed
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.toLowerCase());
      if (normalized.length > 0 && !normalized.includes(value.toLowerCase())) {
        errors.push({
          field: ["transform", field],
          code: "TRANSFORM_VALUE_NOT_ALLOWED",
          message: `${field} is not allowed by the selected CDN configuration`,
        });
      }
    };

    checkRange("maxWidth", values.width, "minWidth", "maxWidth");
    checkRange("maxHeight", values.height, "minHeight", "maxHeight");
    checkRange("scale", values.scale, "minScale", "maxScale");
    checkRange("quality", values.quality, "minQuality", "maxQuality");
    checkAllowed("preferredContentType", values.format, "allowedFormats");
    checkAllowed("fit", values.fit, "allowedFits");
    checkAllowed("gravity", values.gravity, "allowedGravities");
    return errors;
  }

  private renderTemplate(
    template: string,
    values: Record<string, string | number | undefined>,
  ): string {
    return template.replace(PLACEHOLDERS, (_match, key: string) => {
      const value = String(values[key] ?? "");
      return ["fit", "gravity", "format"].includes(key) ? encodeURIComponent(value) : value;
    });
  }

  private async applyAdapters(
    context: CdnAdapterContext,
  ): Promise<{ url: string; userErrors: CdnDeliveryError[] }> {
    const userErrors: CdnDeliveryError[] = [];
    let url = context.url;

    if (context.configuration.transformStrategy !== "NONE") {
      const adapter = this.adapters.getTransform(context.configuration.transformStrategy);
      if (!adapter) {
        userErrors.push({
          code: "TRANSFORM_ADAPTER_UNAVAILABLE",
          message: `Transform adapter '${context.configuration.transformStrategy}' is not registered`,
        });
      } else {
        try {
          url = await adapter({ ...context, url });
          this.assertConfiguredOrigin(url, context.configuration.baseUrl);
        } catch {
          userErrors.push({
            code: "TRANSFORM_ADAPTER_FAILED",
            message: "The configured transform adapter failed to build a URL",
          });
        }
      }
    }

    if (userErrors.length === 0 && context.configuration.signingMode !== "NONE") {
      const adapter = this.adapters.getSigning(context.configuration.signingMode);
      if (!adapter) {
        userErrors.push({
          code: "SIGNING_ADAPTER_UNAVAILABLE",
          message: `Signing adapter '${context.configuration.signingMode}' is not registered`,
        });
      } else {
        try {
          url = await adapter({ ...context, url });
          this.assertConfiguredOrigin(url, context.configuration.baseUrl);
        } catch {
          userErrors.push({
            code: "SIGNING_ADAPTER_FAILED",
            message: "The configured signing adapter failed to sign the URL",
          });
        }
      }
    }

    return { url, userErrors };
  }

  private assertConfiguredOrigin(url: string, baseUrl: string): void {
    if (new URL(url).origin !== new URL(baseUrl).origin) {
      throw new Error("CDN adapter returned a URL outside the configured origin");
    }
  }
}

/**
 * Translates a normalized transform value (e.g. "COVER", "AUTO") into
 * whatever token the configured provider expects, via the CdnConfiguration's
 * `transform_config.valueMap`. Falls back to a lowercased normalized value
 * when no explicit mapping is configured for the field.
 */
export function mapValue(
  transformConfig: Record<string, unknown>,
  field: string,
  normalizedValue: string,
): string {
  const valueMap = transformConfig.valueMap as Record<string, Record<string, string>> | undefined;
  return valueMap?.[field]?.[normalizedValue] ?? normalizedValue.toLowerCase();
}

/** Only the supported placeholders, and the object path exactly once. */
function validPlaceholders(template: string): boolean {
  return (
    template.split("{objectPath}").length === 2 && !/[{}]/.test(template.replace(PLACEHOLDERS, ""))
  );
}

function invalidConfig() {
  return {
    code: "INVALID_TRANSFORM_CONFIGURATION",
    message: "Invalid CDN transform configuration",
  };
}
