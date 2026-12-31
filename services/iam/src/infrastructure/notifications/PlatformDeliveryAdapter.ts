import { fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { createTransport, type SendMailOptions } from "nodemailer";
import type SMTPTransport from "nodemailer/lib/smtp-transport/index.js";
import { isForbiddenAddress } from "@zaytra/safe-http";
import { z } from "zod";
import type { DeliveryPurpose } from "../../services/AuthDeliveryPort.js";

interface SmtpClient {
  verify(): Promise<unknown>;
  sendMail(options: SendMailOptions): Promise<{ accepted: readonly unknown[] }>;
  close(): void;
}

interface SmtpDependencies {
  resolve(hostname: string): Promise<readonly string[]>;
  connect(options: SMTPTransport.Options): SmtpClient;
}

const defaults: SmtpDependencies = {
  resolve: async (hostname) =>
    (await lookup(hostname, { all: true })).map(({ address }) => address),
  connect: (options) => createTransport(options),
};

/** A terminal failure never includes a recipient, server response or message body. */
export class PlatformMailRejected extends Error {
  constructor() {
    super("System email delivery rejected");
  }
}

function smtpFailure(error: unknown): "unreachable" | "permanent" | "retry" {
  const { code, command, responseCode } = (error ?? {}) as {
    code?: string;
    command?: string;
    responseCode?: number;
  };
  if (responseCode !== undefined && responseCode >= 400 && responseCode < 500) {
    return "retry";
  }
  if (
    error instanceof PlatformMailRejected ||
    (responseCode !== undefined && responseCode >= 500) ||
    [
      "EAUTH",
      "ETLS",
      "ECERT",
      "ERR_TLS_CERT_ALTNAME_INVALID",
      "CERT_HAS_EXPIRED",
      "SELF_SIGNED_CERT_IN_CHAIN",
      "DEPTH_ZERO_SELF_SIGNED_CERT",
      "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
    ].includes(code ?? "")
  ) {
    return "permanent";
  }
  // Fail over only while establishing a connection, never after submission.
  const connecting = command === "CONN" || command === "CONNECT";
  if (
    responseCode === undefined &&
    (((!command || connecting) &&
      ["ENETUNREACH", "EHOSTUNREACH", "EADDRNOTAVAIL", "ECONNREFUSED"].includes(code ?? "")) ||
      (connecting && ["ECONNECTION", "ETIMEDOUT", "ECONNRESET", "ESOCKET"].includes(code ?? "")))
  ) {
    return "unreachable";
  }
  return "retry";
}

export interface PlatformMessage {
  reference: string;
  recipient: string;
  locale: string;
  expiresAt: string;
  purpose: Exclude<DeliveryPurpose, "phone_otp"> | "invitation" | "security" | "test" | "notice";
  notice?: { subject: string; text: string };
  secret: string;
}

const templates = {
  en: {
    invitation: [
      "Zaytra operator invitation",
      "In your Admin profile, choose Accept operator invitation and enter this code",
    ],
    security: [
      "Zaytra platform access changed",
      "Your platform access has changed. Contact your instance Owner if this was unexpected.",
    ],
    test: ["Zaytra system mail test", "System email delivery is working."],
    email_otp: ["Sign in to Zaytra", "Enter this one-time code to sign in"],
    verify: ["Verify your Zaytra email", "Verify your email using this one-time link"],
    change: [
      "Confirm your new Zaytra email",
      "Open this link in the browser where you requested the change",
    ],
    recovery: ["Reset your Zaytra password", "Choose a new password using this one-time link"],
    operator: "Use this one-time code to confirm your email",
    expires: "Expires at",
    ignore: "If you did not request this, you can ignore this message.",
  },
} as const;

export function platformEmail(message: PlatformMessage) {
  let locale = "en";
  try {
    const [canonical] = Intl.getCanonicalLocales(message.locale);
    if (canonical?.split("-")[0] === "en") {
      locale = canonical;
    }
  } catch {
    // Invalid profile locales use the same fallback as unsupported languages.
  }
  if (message.purpose === "notice") {
    if (!message.notice || /[\r\n]/.test(message.notice.subject)) {
      throw new PlatformMailRejected();
    }
    return { subject: message.notice.subject, text: message.notice.text };
  }
  const copy = templates.en;
  const [subject, instruction] = copy[message.purpose];
  if (message.purpose === "test" || message.purpose === "security") {
    return { subject, text: instruction };
  }
  const time = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "long",
    timeZone: "UTC",
  }).format(new Date(message.expiresAt));
  const prompt =
    ["verify", "change"].includes(message.purpose) && !message.secret.startsWith("http")
      ? copy.operator
      : instruction;
  return {
    subject,
    text: [prompt, message.secret, copy.expires + " " + time, copy.ignore].join("\n\n"),
  };
}

/** The endpoint and From address come exclusively from the operator. Pin each DNS answer for the connection. */
export class PlatformDeliveryAdapter {
  private constructor(
    private readonly endpoint: URL,
    private readonly from: { address: string; name: string },
    private readonly local: boolean,
    private readonly dependencies: SmtpDependencies,
  ) {}

  static fromEnvironment(
    env: NodeJS.ProcessEnv,
    sandbox: boolean,
    dependencies: SmtpDependencies = defaults,
  ): PlatformDeliveryAdapter | undefined {
    const {
      IAM_PLATFORM_SMTP_URL: url,
      IAM_PLATFORM_EMAIL_FROM: sender,
      IAM_PLATFORM_EMAIL_NAME: name,
    } = env;
    if (!url && !sender && env.IAM_LOCAL_MAILPIT !== "true") {
      return undefined;
    }
    try {
      const from = {
        address: z.string().email().max(254).parse(sender),
        name: z
          .string()
          .trim()
          .min(1)
          .max(80)
          .regex(/^[^\r\n<>]+$/u)
          .parse(name ?? "Zaytra"),
      };
      const endpoint = new URL(url ?? "");
      const local = z.enum(["false", "true"]).parse(env.IAM_LOCAL_MAILPIT ?? "false") === "true";
      const host = endpoint.hostname;
      if (
        !["smtp:", "smtps:"].includes(endpoint.protocol) ||
        !host ||
        endpoint.search ||
        endpoint.hash ||
        (endpoint.pathname && endpoint.pathname !== "/") ||
        endpoint.port === "0" ||
        Boolean(endpoint.username) !== Boolean(endpoint.password)
      ) {
        throw new Error();
      }
      if (local) {
        if (
          !sandbox ||
          !["localhost", "127.0.0.1"].includes(host) ||
          endpoint.protocol !== "smtp:" ||
          !endpoint.port ||
          endpoint.username
        ) {
          throw new Error();
        }
      } else if (
        isIP(host) ||
        !/^[a-z0-9.-]+\.[a-z]{2,}$/iu.test(host) ||
        host.toLowerCase().endsWith(".localhost")
      ) {
        throw new Error();
      }
      decodeURIComponent(endpoint.username);
      decodeURIComponent(endpoint.password);
      return new PlatformDeliveryAdapter(endpoint, from, local, dependencies);
    } catch {
      throw new Error("Invalid system SMTP configuration");
    }
  }

  private async withTransport(action: (smtp: SmtpClient) => Promise<void>): Promise<void> {
    const addresses = this.local
      ? ["127.0.0.1"]
      : [...new Set(await this.dependencies.resolve(this.endpoint.hostname))];
    if (!this.local && addresses.some((host) => !isIP(host) || isForbiddenAddress(host))) {
      throw new PlatformMailRejected();
    }
    for (const host of addresses) {
      const smtp = this.transport(host);
      try {
        await action(smtp);
        return;
      } catch (error) {
        const failure = smtpFailure(error);
        if (failure === "permanent") {
          throw new PlatformMailRejected();
        }
        if (failure !== "unreachable") {
          break;
        }
      } finally {
        smtp.close();
      }
    }
    throw new Error("System SMTP temporarily unavailable");
  }

  private transport(host: string) {
    const { hostname, port, protocol, username, password } = this.endpoint;
    const secure = protocol === "smtps:";
    return this.dependencies.connect({
      host,
      port: Number(port || (secure ? 465 : 587)),
      secure,
      requireTLS: !this.local && !secure,
      ignoreTLS: this.local,
      tls: { servername: hostname, minVersion: "TLSv1.2", rejectUnauthorized: true },
      ...(username
        ? { auth: { user: decodeURIComponent(username), pass: decodeURIComponent(password) } }
        : {}),
      disableFileAccess: true,
      disableUrlAccess: true,
      logger: false,
      debug: false,
      connectionTimeout: 5000,
      greetingTimeout: 5000,
      socketTimeout: 10000,
    });
  }

  async assertReady() {
    try {
      await this.withTransport(async (smtp) => {
        await smtp.verify();
      });
    } catch {
      throw new Error("Mandatory system SMTP is unavailable");
    }
  }

  async send(message: PlatformMessage) {
    if (!z.string().email().max(320).safeParse(message.recipient).success) {
      throw new PlatformMailRejected();
    }
    await this.withTransport(async (smtp) => {
      if (message.expiresAt <= fromEpochMilliseconds(Date.now())) {
        throw new PlatformMailRejected();
      }
      const result = await smtp.sendMail({
        from: this.from,
        to: { address: message.recipient, name: "" },
        messageId: `<${message.reference}@${this.from.address.split("@")[1]}>`,
        ...platformEmail(message),
      });
      if (!result.accepted.length) {
        throw new PlatformMailRejected();
      }
    });
  }
}
