import Handlebars from "handlebars";

const MAX_TEMPLATE_SIZE = 128 * 1024;
const MAX_RENDERED_SIZE = 512 * 1024;
const MAX_RENDER_TIME_MS = 250;
const MAX_COMPILED_TEMPLATES = 1_000;

/**
 * `html` escapes interpolated values for an HTML body. `text` keeps them as they are, for an email
 * subject, a plain-text email part and an SMS, where an HTML entity would reach the reader as is.
 */
export type TemplateOutputFormat = "html" | "text";

export class HandlebarsTemplateEngine {
  private readonly handlebars = Handlebars.create();
  private readonly cache = new Map<string, Handlebars.TemplateDelegate>();

  constructor() {
    // `{{date value}}`, `{{date value "date"}}` or `{{date value "time"}}`: the locale of the
    // selected template and the project time zone.
    this.handlebars.registerHelper("date", (value: string, ...rest: unknown[]) => {
      const options = rest.pop() as Handlebars.HelperOptions;
      const style = rest[0] ?? "datetime";
      if (style !== "datetime" && style !== "date" && style !== "time") {
        throw new Error('The date helper style is "datetime", "date" or "time"');
      }
      return new Intl.DateTimeFormat(renderLocale(options), {
        ...(style !== "time" ? { dateStyle: "medium" as const } : {}),
        ...(style !== "date" ? { timeStyle: "short" as const } : {}),
        timeZone: projectTimezone(options),
      }).format(new Date(value));
    });
    this.handlebars.registerHelper("number", (value: number, options: Handlebars.HelperOptions) =>
      new Intl.NumberFormat(renderLocale(options)).format(value),
    );
    this.handlebars.registerHelper("url", (value: string) => {
      const url = new URL(value);
      if (!["https:", "http:"].includes(url.protocol)) {
        throw new Error("Template URL uses an unsupported scheme");
      }
      return url.toString();
    });
    this.handlebars.registerHelper("default", (value: unknown, fallback: unknown) =>
      value === undefined || value === null || value === "" ? fallback : value,
    );
    this.handlebars.registerHelper("eq", (left, right) => left === right);
    this.handlebars.registerHelper("and", (...args) => args.slice(0, -1).every(Boolean));
    this.handlebars.registerHelper("or", (...args) => args.slice(0, -1).some(Boolean));
    this.handlebars.registerHelper("not", (value) => !value);
    this.handlebars.registerHelper("uppercase", (value) => String(value).toUpperCase());
    this.handlebars.registerHelper("lowercase", (value) => String(value).toLowerCase());
  }

  /** `locale` is the locale of the selected template; dates use the project time zone. */
  render(
    source: string,
    data: Record<string, unknown>,
    cacheKey: string,
    locale: string,
    format: TemplateOutputFormat,
  ): string {
    const startedAt = performance.now();
    if (Buffer.byteLength(source, "utf8") > MAX_TEMPLATE_SIZE) {
      throw new Error("Template source exceeds the size limit");
    }
    const key = `${format}:${cacheKey}`;
    let template = this.cache.get(key);
    if (!template) {
      template = this.handlebars.compile(source, {
        strict: true,
        noEscape: format === "text",
        preventIndent: true,
      });
      this.cache.set(key, template);
      if (this.cache.size > MAX_COMPILED_TEMPLATES) {
        const oldest = this.cache.keys().next().value as string | undefined;
        if (oldest) {
          this.cache.delete(oldest);
        }
      }
    }
    const output = template(data, {
      data: { locale },
      allowProtoMethodsByDefault: false,
      allowProtoPropertiesByDefault: false,
    });
    if (Buffer.byteLength(output, "utf8") > MAX_RENDERED_SIZE) {
      throw new Error("Rendered notification exceeds the size limit");
    }
    if (performance.now() - startedAt > MAX_RENDER_TIME_MS) {
      throw new Error("Template compile/render exceeded the time budget");
    }
    return output;
  }
}

function renderLocale(options: Handlebars.HelperOptions): string {
  return (options.data as { locale?: string } | undefined)?.locale ?? "en";
}

function projectTimezone(options: Handlebars.HelperOptions): string {
  const root = (options.data as { root?: { project?: { timezone?: unknown } } } | undefined)?.root;
  return typeof root?.project?.timezone === "string" ? root.project.timezone : "UTC";
}
