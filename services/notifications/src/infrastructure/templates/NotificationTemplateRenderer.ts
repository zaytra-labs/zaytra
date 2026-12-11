import { createHash } from "node:crypto";
import { decodeHTML } from "entities";
import type {
  NotificationChannel,
  NotificationDefinitionKey,
  PreviewNotificationResult,
} from "@zaytra/broker-contracts";
import type { TemplateRepository } from "../../repositories/templates/TemplateRepository.js";
import {
  createDefaultTemplateManifest,
  templateId,
  type DefaultTemplate,
} from "../../templates/manifest.js";
import { HandlebarsTemplateEngine } from "./HandlebarsTemplateEngine.js";
import { withProjectEnvelope, type ProjectEnvelope } from "./ProjectEnvelope.js";
import { calculateSmsSegments } from "./SmsSegmentCalculator.js";
import {
  TemplateVariableValidator,
  type TemplateValidationIssue,
} from "./TemplateVariableValidator.js";
import type { TemplateDefinitionRegistry } from "./TemplateDefinitionRegistry.js";

export interface RenderedNotification {
  subject?: string;
  html?: string;
  text: string;
  locale: string;
  contentHash: string;
  templateRevisionId?: string;
  templateRevision?: number;
  templateSourceVersion?: string;
  sms?: { encoding: "GSM_7" | "UCS_2"; segmentCount: number; length: number };
}

type ActiveTemplate = NonNullable<Awaited<ReturnType<TemplateRepository["findActive"]>>>;

export type TemplateSourceField = "SUBJECT" | "BODY" | "PLAIN_TEXT";

export interface StructuredTemplateValidationIssue extends TemplateValidationIssue {
  field: TemplateSourceField;
}

export class NotificationTemplateRenderer {
  private readonly engine = new HandlebarsTemplateEngine();
  private readonly validator = new TemplateVariableValidator();
  private readonly defaults: ReadonlyMap<string, DefaultTemplate>;

  constructor(
    private readonly definitions: TemplateDefinitionRegistry,
    private readonly templates: TemplateRepository,
  ) {
    this.defaults = createDefaultTemplateManifest(definitions);
    for (const template of this.defaults.values()) {
      const issues = this.validateSources({
        key: template.key,
        channel: template.channel,
        subjectTemplate: template.subjectTemplate,
        bodyTemplate: template.bodyTemplate,
        plainTextTemplate: template.plainTextTemplate,
      });
      if (issues.length > 0) {
        throw new Error(
          `Invalid default template ${template.key}/${template.channel}: ${issues
            .map((issue) => `${issue.code}@${issue.line}:${issue.column}`)
            .join(", ")}`,
        );
      }
    }
  }

  validateSources(input: {
    key: NotificationDefinitionKey;
    channel: NotificationChannel;
    subjectTemplate?: string;
    bodyTemplate: string;
    plainTextTemplate?: string;
  }): TemplateValidationIssue[] {
    return this.validateSourcesStructured(input);
  }

  validateSourcesStructured(input: {
    key: NotificationDefinitionKey;
    channel: NotificationChannel;
    subjectTemplate?: string;
    bodyTemplate: string;
    plainTextTemplate?: string;
  }): StructuredTemplateValidationIssue[] {
    const definition = this.definitions.get(input.key);
    const issues = [
      ...(input.subjectTemplate
        ? this.validator
            .validate(input.subjectTemplate, definition.variables)
            .map((issue) => ({ ...issue, field: "SUBJECT" as const }))
        : []),
      ...this.validator
        .validate(input.bodyTemplate, definition.variables)
        .map((issue) => ({ ...issue, field: "BODY" as const })),
      ...(input.plainTextTemplate
        ? this.validator
            .validate(input.plainTextTemplate, definition.variables)
            .map((issue) => ({ ...issue, field: "PLAIN_TEXT" as const }))
        : []),
    ];
    if (input.channel === "EMAIL") {
      try {
        assertSafeEmailHtml(input.bodyTemplate);
      } catch (error) {
        issues.push({
          field: "BODY",
          line: 1,
          column: 1,
          code: "UNSAFE_EMAIL_HTML",
          message: error instanceof Error ? error.message : "Email HTML is unsafe",
        });
      }
    }
    return issues;
  }

  async render(input: {
    key: NotificationDefinitionKey;
    channel: NotificationChannel;
    data: Record<string, unknown>;
    recipientLocale?: string;
    eventLocale?: string;
    projectDefaultLocale?: string;
  }): Promise<RenderedNotification> {
    // Materialized data was checked against the contract once, before it was stored.
    const { data } = input;
    const locales = unique([
      input.recipientLocale,
      input.eventLocale,
      input.projectDefaultLocale,
      "en",
    ]);
    const selected = await this.resolveTemplate(input.key, input.channel, locales);
    return this.renderSources({
      key: input.key,
      channel: input.channel,
      data,
      locale: selected.locale,
      subjectTemplate: selected.subjectTemplate,
      bodyTemplate: selected.bodyTemplate,
      plainTextTemplate: selected.plainTextTemplate,
      cachePrefix: selected.cachePrefix,
      templateRevisionId: selected.templateRevisionId,
      templateRevision: selected.templateRevision,
      templateSourceVersion: selected.templateSourceVersion,
    });
  }

  /**
   * Renders the definition's sample data with the real `project` envelope, with the given draft
   * sources or else the effective template.
   */
  async preview(input: {
    key: NotificationDefinitionKey;
    channel: NotificationChannel;
    locale?: string;
    project: ProjectEnvelope;
    subjectTemplate?: string;
    bodyTemplate?: string;
    plainTextTemplate?: string;
  }): Promise<PreviewNotificationResult> {
    const definition = this.definitions.get(input.key);
    const data = withProjectEnvelope(definition.sampleData, input.project);
    if (input.bodyTemplate !== undefined) {
      const issues = this.validateSources({
        key: input.key,
        channel: input.channel,
        subjectTemplate: input.subjectTemplate,
        bodyTemplate: input.bodyTemplate,
        plainTextTemplate: input.plainTextTemplate,
      });
      if (issues.length > 0) {
        throw new Error(
          issues
            .map((issue) => `${issue.code}@${issue.line}:${issue.column} ${issue.message}`)
            .join("; "),
        );
      }
      const rendered = this.renderSources({
        key: input.key,
        channel: input.channel,
        data,
        locale: input.locale ?? input.project.defaultLocale,
        subjectTemplate: input.subjectTemplate,
        bodyTemplate: input.bodyTemplate,
        plainTextTemplate: input.plainTextTemplate,
        cachePrefix: `preview:${hash(
          JSON.stringify([input.subjectTemplate, input.bodyTemplate, input.plainTextTemplate]),
        )}`,
      });
      return {
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        locale: rendered.locale,
        warnings: [],
        sms: rendered.sms,
      };
    }
    const rendered = await this.render({
      key: input.key,
      channel: input.channel,
      data,
      recipientLocale: input.locale,
      projectDefaultLocale: input.project.defaultLocale,
    });
    return {
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      locale: rendered.locale,
      warnings: [],
      sms: rendered.sms,
    };
  }

  async getEffectiveTemplate(input: {
    key: NotificationDefinitionKey;
    channel: NotificationChannel;
    locale: string;
  }) {
    const result = (await this.getEffectiveTemplates([input]))[0]!;
    if (result instanceof Error) {
      throw result;
    }
    return result;
  }

  async getEffectiveTemplates(
    inputs: readonly {
      key: NotificationDefinitionKey;
      channel: NotificationChannel;
      locale: string;
    }[],
  ) {
    const supportedInputs = inputs.filter(
      (
        input,
      ): input is {
        key: NotificationDefinitionKey;
        channel: Extract<NotificationChannel, "EMAIL" | "SMS">;
        locale: string;
      } => input.channel === "EMAIL" || input.channel === "SMS",
    );
    const lookupKeys = supportedInputs.flatMap((input) =>
      unique([input.locale, "en"]).map((locale) => ({ ...input, locale })),
    );
    const activeTemplates =
      lookupKeys.length === 0 ? [] : await this.templates.findActiveMany(lookupKeys);
    const activeByTemplateId = new Map(
      activeTemplates.map((active) => [
        templateId(
          active.revision.definitionKey as NotificationDefinitionKey,
          active.revision.channel,
          active.revision.locale,
        ),
        active,
      ]),
    );

    return inputs.map((input) => {
      try {
        if (input.channel !== "EMAIL" && input.channel !== "SMS") {
          throw new Error("CHANNEL_DOES_NOT_SUPPORT_TEMPLATES");
        }
        const selected = this.selectTemplate(
          input.key,
          input.channel,
          unique([input.locale, "en"]),
          activeByTemplateId,
        );
        return {
          key: input.key,
          channel: input.channel,
          locale: selected.locale,
          source: selected.templateRevisionId ? "REVISION" : "DEFAULT",
          subjectTemplate: selected.subjectTemplate,
          bodyTemplate: selected.bodyTemplate,
          plainTextTemplate: selected.plainTextTemplate,
          revisionId: selected.templateRevisionId,
          revision: selected.templateRevision,
          sourceVersion: selected.templateSourceVersion,
        };
      } catch (error) {
        return error instanceof Error ? error : new Error(String(error));
      }
    });
  }

  private renderSources(input: {
    key: NotificationDefinitionKey;
    channel: NotificationChannel;
    data: Record<string, unknown>;
    locale: string;
    subjectTemplate?: string;
    bodyTemplate: string;
    plainTextTemplate?: string;
    cachePrefix: string;
    templateRevisionId?: string;
    templateRevision?: number;
    templateSourceVersion?: string;
  }): RenderedNotification {
    const subject = input.subjectTemplate
      ? this.engine.render(
          input.subjectTemplate,
          input.data,
          `${input.cachePrefix}:subject`,
          input.locale,
          "text",
        )
      : undefined;
    const body = this.engine.render(
      input.bodyTemplate,
      input.data,
      `${input.cachePrefix}:body`,
      input.locale,
      input.channel === "EMAIL" ? "html" : "text",
    );
    if (input.channel === "EMAIL") {
      assertSafeEmailHtml(body);
      const text = input.plainTextTemplate
        ? this.engine.render(
            input.plainTextTemplate,
            input.data,
            `${input.cachePrefix}:text`,
            input.locale,
            "text",
          )
        : htmlToText(body);
      const contentHash = hash(JSON.stringify({ subject, html: body, text }));
      return {
        subject,
        html: body,
        text,
        locale: input.locale,
        contentHash,
        templateRevisionId: input.templateRevisionId,
        templateRevision: input.templateRevision,
        templateSourceVersion: input.templateSourceVersion,
      };
    }
    if (input.channel === "SMS") {
      const sms = calculateSmsSegments(body);
      return {
        text: body,
        locale: input.locale,
        contentHash: hash(body),
        templateRevisionId: input.templateRevisionId,
        templateRevision: input.templateRevision,
        templateSourceVersion: input.templateSourceVersion,
        sms,
      };
    }
    throw new Error(`Unsupported template channel ${input.channel}`);
  }

  private async resolveTemplate(
    key: NotificationDefinitionKey,
    channel: Extract<NotificationChannel, "EMAIL" | "SMS">,
    locales: string[],
  ) {
    const activeTemplates = await this.templates.findActiveMany(
      locales.map((locale) => ({ key, channel, locale })),
    );
    const activeByTemplateId = new Map(
      activeTemplates.map((active) => [
        templateId(
          active.revision.definitionKey as NotificationDefinitionKey,
          active.revision.channel,
          active.revision.locale,
        ),
        active,
      ]),
    );
    return this.selectTemplate(key, channel, locales, activeByTemplateId);
  }

  private selectTemplate(
    key: NotificationDefinitionKey,
    channel: Extract<NotificationChannel, "EMAIL" | "SMS">,
    locales: string[],
    activeByTemplateId: ReadonlyMap<string, ActiveTemplate>,
  ) {
    for (const locale of locales) {
      const active = activeByTemplateId.get(templateId(key, channel, locale));
      if (active) {
        return {
          locale,
          subjectTemplate: active.revision.subjectTemplate ?? undefined,
          bodyTemplate: active.revision.bodyTemplate,
          plainTextTemplate: active.revision.plainTextTemplate ?? undefined,
          cachePrefix: `revision:${active.revision.id}:${active.revision.sourceHash}`,
          templateRevisionId: active.revision.id,
          templateRevision: active.revision.revision,
        };
      }
    }
    for (const locale of locales) {
      const fallback =
        this.defaults.get(templateId(key, channel, locale)) ??
        this.defaults.get(templateId(key, channel, "en"));
      if (fallback) {
        return {
          locale: fallback.locale,
          subjectTemplate: fallback.subjectTemplate,
          bodyTemplate: fallback.bodyTemplate,
          plainTextTemplate: fallback.plainTextTemplate,
          cachePrefix: `default:${fallback.sourceVersion}:${key}:${channel}:${fallback.locale}`,
          templateSourceVersion: fallback.sourceVersion,
        };
      }
    }
    throw new Error(`No template found for ${key}/${channel}`);
  }
}

function unique(values: Array<string | undefined>): string[] {
  return [...new Set(values.filter((value): value is string => Boolean(value)))];
}

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function assertSafeEmailHtml(html: string): void {
  if (
    /<\s*(script|iframe|object|embed|form)\b/i.test(html) ||
    /\son[a-z]+\s*=/i.test(html) ||
    /\bjavascript\s*:/i.test(html)
  ) {
    throw new Error("Rendered email HTML contains unsafe markup");
  }
}

/** Plain-text part of an email whose template has no plain-text source. */
export function htmlToText(html: string): string {
  const text = html
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/\s*(p|div|li|h[1-6])\s*>/gi, "\n")
    .replace(/<[^>]+>/g, "");
  // Every HTML5 entity in one pass: `&amp;lt;` becomes `&lt;` and is not decoded twice.
  return decodeHTML(text)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
