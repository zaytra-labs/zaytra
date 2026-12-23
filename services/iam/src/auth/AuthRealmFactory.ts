import { getServiceConfig, isSandbox } from "@zaytra/service-config";
import { z } from "zod";
import { iamTransactions } from "../infrastructure/db/database.js";
import type {
  ApplicationAuthConfigurationRepository,
  ActiveRealmConfiguration,
} from "../repositories/ApplicationAuthConfigurationRepository.js";
import {
  applicationAuthDeliveryProfileSchema,
  applicationAuthMutableConfigurationSchema,
  createApplicationResource,
  normalizeApplicationAuthOrigin,
} from "./applicationAuthConfiguration.js";
import { platformBinding } from "./platformBootstrap.js";
import {
  createRealmProvider,
  type Auth,
  type AuthRuntimeConfiguration,
  type AuthProviderDependencies,
} from "./auth.js";
import {
  createEffectiveApplicationAuthRouteManifest,
  type EffectiveApplicationAuthRouteManifest,
} from "./applicationAuthRouteManifest.js";
import { authMethodPolicy } from "./authMethods.js";
import {
  realmBasePath,
  type RealmLocator,
  type AuthRealm,
  type ApplicationRealm,
  type PlatformRealm,
} from "./AuthScope.js";

export interface AuthRealmRuntime<R extends AuthRealm = AuthRealm> {
  readonly realm: R;
  readonly auth: Auth;
  readonly configurationRevision: number;
  readonly secretKeyVersion: number;
  readonly resource: string;
  readonly issuer: string;
  readonly basePath: string;
  readonly policy: AuthRuntimeConfiguration["policy"];
  readonly defaultLocale: AuthRuntimeConfiguration["defaultLocale"];
  readonly trustedOrigins: readonly string[];
  readonly routeManifest: EffectiveApplicationAuthRouteManifest;
}

export type PlatformAuthRuntime = AuthRealmRuntime<PlatformRealm>;
export type ApplicationAuthRuntime = AuthRealmRuntime<ApplicationRealm>;

type ConfigurationSource = Pick<
  ApplicationAuthConfigurationRepository,
  "findActiveRealm" | "realmOrigins" | "listConfiguredProviders" | "findDeliveryProfile"
>;

export interface AuthRealmFactoryOptions extends AuthProviderDependencies {
  configurations: ConfigurationSource;
  publicBaseUrl: string;
  hardTtlMs?: number;
  maxEntries?: number;
  now?: () => number;
}

interface CacheEntry {
  runtime: AuthRealmRuntime;
  version: string;
  expiresAt: number;
}

interface DeliveryState {
  email: boolean;
  sms: boolean;
}

interface Resolution {
  readers: number;
  builds: Map<string, Promise<AuthRealmRuntime | null>>;
  probes: Map<string, Promise<DeliveryState>>;
}

export class RealmChangedError extends Error {}

export class InactiveRealmError extends Error {
  constructor() {
    super("Authentication realm is not active");
  }
}

function locatorKey(locator: RealmLocator) {
  if (locator.kind === "platform") {
    return locator.mode === "OPERATOR" ? "operator" : "platform";
  }
  if (
    locator.kind !== "application" ||
    !z.string().uuid().safeParse(locator.applicationId).success
  ) {
    throw new InactiveRealmError();
  }
  return `application:${locator.applicationId}`;
}

function versionOf({
  realm,
  revision,
  configuration,
  clientRevision,
  socialSignIn,
  requireMfa,
}: ActiveRealmConfiguration) {
  return JSON.stringify([realm, revision, configuration, clientRevision, socialSignIn, requireMfa]);
}

/**
 * Read the active revision on every resolution, including a cache hit. This replaces the
 * HTTP pre-check and keeps each replica correct even if a notification is lost.
 * Never cache an uncommitted configuration or a failed provider initialization.
 */
export class AuthRealmFactory {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly pending = new Map<string, Resolution>();
  private closed = false;
  private readonly now: () => number;
  private readonly maxEntries: number;
  private readonly ttl: number;
  private readonly publicBaseUrl: string;
  private readonly unsubscribe?: () => void;

  constructor(private readonly options: AuthRealmFactoryOptions) {
    this.now = options.now ?? Date.now;
    this.maxEntries = options.maxEntries ?? 100;
    this.ttl = options.hardTtlMs ?? 300_000;
    if (
      !Number.isSafeInteger(this.maxEntries) ||
      this.maxEntries < 1 ||
      !Number.isSafeInteger(this.ttl) ||
      this.ttl < 1 ||
      this.ttl > 300_000
    ) {
      throw new Error("Invalid authentication runtime cache configuration");
    }
    const url = new URL(options.publicBaseUrl);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== "/" ||
      url.hostname.includes("*")
    ) {
      throw new Error("IAM_PUBLIC_BASE_URL must be an HTTP(S) origin");
    }
    this.publicBaseUrl = url.origin;
    this.unsubscribe = options.liveStateInvalidation?.subscribe((event) => {
      if (event.kind === "application" || event.kind === "client") {
        this.invalidate({ kind: "application", applicationId: event.applicationId });
      }
    });
  }

  resolve(locator: {
    kind: "platform";
    mode?: "OPERATOR";
  }): Promise<AuthRealmRuntime<PlatformRealm>>;
  resolve(locator: { kind: "application"; applicationId: string }): Promise<ApplicationAuthRuntime>;
  resolve(locator: RealmLocator): Promise<AuthRealmRuntime>;
  resolve(locator: RealmLocator): Promise<AuthRealmRuntime> {
    return this.load(locator, false);
  }

  /** Protocol requests do not offer delivery methods. Keep their providers separate
   * so discovery or refresh cannot publish a reduced policy to interactive callers. */
  resolveProtocol(
    locator: RealmLocator,
    purpose: "access" | "token-management" = "access",
  ): Promise<AuthRealmRuntime> {
    return this.load(
      locator,
      locator.kind === "application",
      purpose === "token-management" && locator.kind === "application",
    );
  }

  private async load(
    locator: RealmLocator,
    protocol: boolean,
    tokenManagement = false,
  ): Promise<AuthRealmRuntime> {
    const owner = locatorKey(locator);
    let key = owner;
    if (tokenManagement) {
      key += ":management";
    } else if (protocol) {
      key += ":protocol";
    }
    const selection = Object.freeze({ ...locator });
    const isolated = iamTransactions(this.options.db).isInTransaction();
    for (let attempt = 0; attempt < 3; attempt++) {
      if (this.closed) {
        throw new Error("Authentication factory is closed");
      }
      // Never share an uncommitted policy or let a new request join an older policy read.
      const state = isolated ? undefined : this.acquire(key);
      try {
        const snapshot = await this.options.configurations.findActiveRealm(
          selection,
          tokenManagement,
        );
        if (
          !snapshot ||
          locatorKey(snapshot.realm) !== owner ||
          snapshot.configuration.realmId !== snapshot.realm.id
        ) {
          throw new InactiveRealmError();
        }
        // Never hold a transaction open for Apps. An isolated policy cannot advertise
        // delivery capabilities that have not been checked outside the transaction.
        const probe = !protocol && !(isolated && snapshot.realm.kind === "application");
        const delivery = probe
          ? await this.probeDelivery(snapshot, state)
          : { email: false, sms: false };
        if (!state) {
          const runtime = await this.build(selection, snapshot, delivery, probe, tokenManagement);
          if (runtime) {
            return runtime;
          }
          continue;
        }
        if (this.pending.get(key) !== state) {
          continue;
        }
        // A temporary provider outage must not replace a healthy provider. Only
        // live probes select an interactive variant, and all variants share the LRU.
        const variant = key + ":" + Number(delivery.email) + Number(delivery.sms);
        const version = JSON.stringify([versionOf(snapshot), delivery]);
        const cached = this.cache.get(variant);
        if (cached && cached.version === version && cached.expiresAt > this.now()) {
          this.cache.delete(variant);
          this.cache.set(variant, cached);
          return cached.runtime;
        }
        let build = state.builds.get(version);
        if (!build) {
          build = this.build(selection, snapshot, delivery, probe, tokenManagement).finally(() => {
            state.builds.delete(version);
          });
          state.builds.set(version, build);
        }
        const runtime = await build;
        if (!runtime || this.pending.get(key) !== state) {
          continue;
        }
        // A later read may have published a different version while this build was awaiting SQL.
        const published = this.cache.get(variant);
        if (published && published !== cached) {
          if (published.version === version && published.expiresAt > this.now()) {
            return published.runtime;
          }
          continue;
        }
        this.cache.delete(variant);
        this.cache.set(variant, { runtime, version, expiresAt: this.now() + this.ttl });
        if (this.cache.size > this.maxEntries) {
          this.cache.delete(this.cache.keys().next().value!);
        }
        return runtime;
      } finally {
        if (state && --state.readers === 0 && this.pending.get(key) === state) {
          this.pending.delete(key);
        }
      }
    }
    throw new RealmChangedError("Authentication configuration changed during load");
  }

  private acquire(key: string): Resolution {
    const state: Resolution = this.pending.get(key) ?? {
      readers: 0,
      builds: new Map(),
      probes: new Map(),
    };
    state.readers++;
    this.pending.set(key, state);
    return state;
  }

  invalidate(locator: RealmLocator) {
    const key = locatorKey(locator);
    this.pending.delete(key);
    this.pending.delete(key + ":protocol");
    this.pending.delete(key + ":management");
    for (const entry of this.cache.keys()) {
      if (entry.startsWith(key + ":")) {
        this.cache.delete(entry);
      }
    }
  }

  close() {
    this.closed = true;
    this.unsubscribe?.();
    this.pending.clear();
    this.cache.clear();
  }

  private async build(
    locator: RealmLocator,
    snapshot: ActiveRealmConfiguration,
    delivery: DeliveryState,
    probe: boolean,
    tokenManagement: boolean,
  ) {
    const config = await this.configuration(snapshot, delivery, probe);
    const auth = createRealmProvider(config, this.options);
    await auth.$context;
    if (probe) {
      const checked = await this.deliveryState(snapshot);
      if (delivery.email !== checked.email || delivery.sms !== checked.sms) {
        return null;
      }
    }
    const current = await this.options.configurations.findActiveRealm(locator, tokenManagement);
    if (!current) {
      throw new InactiveRealmError();
    }
    if (versionOf(current) !== versionOf(snapshot)) {
      return null;
    }
    return Object.freeze({
      realm: config.realm,
      auth,
      configurationRevision: config.revision,
      secretKeyVersion: config.secretKeyVersion,
      resource: config.resource,
      issuer: config.issuer,
      basePath: config.basePath,
      policy: config.policy,
      defaultLocale: config.defaultLocale,
      trustedOrigins: Object.freeze([...config.trustedOrigins]),
      routeManifest: createEffectiveApplicationAuthRouteManifest(config.policy),
    });
  }

  private probeDelivery(snapshot: ActiveRealmConfiguration, state?: Resolution) {
    if (!state || snapshot.realm.kind === "platform") {
      return this.deliveryState(snapshot);
    }
    const version = versionOf(snapshot);
    const existing = state.probes.get(version);
    if (existing) {
      return existing;
    }
    // Share only overlapping work. The next request must observe a changed sender.
    const pending = this.deliveryState(snapshot).finally(() => state.probes.delete(version));
    state.probes.set(version, pending);
    return pending;
  }

  // Sender projects and notification installations can change independently of the IAM revision.
  private async deliveryState({
    realm,
    configuration,
  }: ActiveRealmConfiguration): Promise<DeliveryState> {
    const { delivery } = this.options;
    if (realm.kind === "platform") {
      return { email: this.options.platformVerification.available, sms: false };
    }
    const needsEmail =
      configuration.emailVerificationRequired ||
      configuration.emailOtpSignInEnabled ||
      configuration.passwordResetEnabled;
    return {
      email: needsEmail && (await delivery.available(realm, "email")),
      sms: configuration.phoneOtpSignInEnabled && (await delivery.available(realm, "sms")),
    };
  }

  private async configuration(
    snapshot: ActiveRealmConfiguration,
    delivery: DeliveryState,
    probe: boolean,
  ): Promise<AuthRuntimeConfiguration> {
    const { configuration, revision } = snapshot;
    const realm = Object.freeze(snapshot.realm);
    const {
      realmId,
      resource,
      secretKeyVersion,
      createdAt: _created,
      updatedAt: _updated,
      ...fields
    } = configuration;
    const expected =
      realm.kind === "platform"
        ? platformBinding(realm).resource
        : createApplicationResource(realm.applicationId);
    if (resource !== expected || !Number.isSafeInteger(revision) || revision < 1) {
      throw new Error("Invalid authentication realm policy");
    }
    this.options.keyring.assertVersionsAvailable([secretKeyVersion]);
    const settings = applicationAuthMutableConfigurationSchema.parse(fields);
    const { configurations, platformVerification } = this.options;
    if (
      realm.kind === "platform" &&
      settings.emailVerificationRequired !== platformVerification.required
    ) {
      throw new Error("Platform verification policy does not match system delivery");
    }
    // A transaction-bound resolution shares one PostgreSQL connection. Serialize these
    // reads on a miss, while simultaneous callers share the same in-flight load.
    const origins =
      realm.kind === "platform" && snapshot.callbacks
        ? snapshot.callbacks.map((url) => ({ origin: new URL(url).origin }))
        : await configurations.realmOrigins(realmId);
    const ops = realm.kind === "platform" && realm.mode === "OPERATOR";
    const providers =
      snapshot.requireMfa || snapshot.socialSignIn === false
        ? []
        : await configurations.listConfiguredProviders(realmId);
    const deliveryProfile =
      probe && realm.kind === "application"
        ? await configurations.findDeliveryProfile(realm.applicationId)
        : null;
    if (deliveryProfile) {
      const {
        transportProfile,
        senderIdentity,
        emailVerificationTemplateId,
        passwordResetTemplateId,
        emailOtpSignInTemplateId,
        updatedBy,
      } = deliveryProfile;
      if (deliveryProfile.realmId !== realm.id) {
        throw new Error("Delivery profile realm mismatch");
      }
      applicationAuthDeliveryProfileSchema.parse({
        transportProfile,
        senderIdentity,
        emailVerificationTemplateId,
        passwordResetTemplateId,
        emailOtpSignInTemplateId,
        updatedBy,
      });
    }
    const email = (realm.kind === "platform" || !!deliveryProfile) && delivery.email;
    const policy = authMethodPolicy(
      realm.kind,
      settings,
      {
        verification: email,
        reset: email,
        emailOtp: email,
        sms: delivery.sms,
      },
      providers,
      snapshot.requireMfa,
    );
    const trustedOrigins = origins.map(({ origin }) => {
      const normalized = normalizeApplicationAuthOrigin(origin, {
        allowInsecureLocalhost: isSandbox(getServiceConfig("iam").global),
      });
      if (origin !== normalized) {
        throw new Error("Non-canonical auth origin");
      }
      return normalized;
    });
    const basePath = realmBasePath(realm);
    return {
      realm,
      revision,
      secretKeyVersion,
      publicBaseUrl: this.publicBaseUrl,
      basePath,
      issuer: this.publicBaseUrl + basePath,
      resource,
      trustedOrigins,
      policy,
      defaultLocale: settings.defaultLocale,
      accessTokenTtlSeconds: settings.accessTokenTtlSeconds,
      idTokenTtlSeconds: settings.idTokenTtlSeconds,
      refreshTokenTtlSeconds: ops ? 7200 : settings.refreshTokenTtlSeconds,
      sessionTtlSeconds: ops ? 7200 : settings.sessionTtlSeconds,
      providers: providers.flatMap((provider) => {
        if (!provider.enabled) {
          return [];
        }
        const method = policy.methods.social.find((p) => p.provider === provider.provider);
        return method ? [{ ...provider, disableSignUp: !method.signUp }] : [];
      }),
      deliveryProfile,
    };
  }
}
