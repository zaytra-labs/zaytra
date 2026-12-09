import type { ComponentType, ReactNode } from "react";
import { match, type MatchFunction, type ParamData } from "path-to-regexp";

export type { ParamData };

/**
 * Props contract for module page components.
 */
export interface ModulePageProps {
  params: { slug?: string[] };
  searchParams?: Record<string, string | string[] | undefined>;
  pathParams: ParamData;
}

/**
 * Sidebar configuration.
 */
export interface SidebarConfig {
  label: string;
  icon?: ReactNode;
  order?: number;
  /** Additional route patterns that should keep this sidebar item selected. */
  activePaths?: string[];
}

/**
 * Sidebar item for rendering (with children).
 */
export interface SidebarItem {
  key: string;
  label: string;
  path?: string;
  disabled?: boolean;
  icon?: ReactNode;
  iconKey?: string;
  order?: number;
  activePaths?: string[];
  type?: "group";
  children?: SidebarItem[];
}

/**
 * Layout component type for domains.
 */
export type DomainLayoutComponent = ComponentType<{ children: ReactNode }>;

/**
 * Client component that can push runtime sidebar configuration.
 */
export type SidebarRuntimeComponent = ComponentType;

/**
 * Sidebar configuration for a domain.
 */
export interface DomainSidebarConfig {
  label: string;
  icon?: ReactNode;
  order?: number;
}

/**
 * Configuration for registering a domain (group of modules).
 */
export interface DomainConfig {
  key: string;
  /** Layout component that wraps all pages in this domain */
  layout: DomainLayoutComponent;
  /** Sidebar configuration. If not provided, domain is hidden from sidebar */
  sidebar?: DomainSidebarConfig;
  /** Optional client component for dynamic sidebar contributions */
  sidebarRuntime?: SidebarRuntimeComponent;
}

/**
 * Configuration for a module item (page).
 */
export interface ModuleItemConfig {
  key: string;
  path: string;
  disabled?: boolean;
  component: ComponentType<ModulePageProps>;
  sidebar?: SidebarConfig;
}

/**
 * Configuration for registering a module.
 */
export interface ModuleConfig {
  key: string;
  domain: string;
  localization: { scopes: string[] };
  sidebar?: SidebarConfig;
  items: ModuleItemConfig[];
}

/**
 * Record held inside the registry for path matching.
 */
export interface RegisteredPageRecord {
  localization: { scopes: string[] };
  moduleKey: string;
  itemKey: string;
  domain: string;
  path: string;
  component: ComponentType<ModulePageProps>;
  matcher: MatchFunction<ParamData>;
}

/**
 * Result of a successful module match.
 */
export interface ModuleMatchResult {
  record: RegisteredPageRecord;
  params: ParamData;
  /** Domain configuration (includes layout if registered) */
  domainConfig?: DomainConfig;
}

/**
 * Module Registry for dynamic page module resolution.
 */
export class ModuleRegistry {
  private readonly domains: Map<string, DomainConfig> = new Map();
  private readonly modules: Map<string, ModuleConfig> = new Map();
  private readonly pages: RegisteredPageRecord[] = [];

  registerDomain(config: DomainConfig): void {
    this.domains.set(config.key, config);
  }

  register(config: ModuleConfig): void {
    this.modules.set(config.key, config);

    if (!config.items || !Array.isArray(config.items)) {
      console.warn(`Module "${config.key}" has no items`);
      return;
    }

    for (const item of config.items) {
      const matcher = match(item.path, { decode: decodeURIComponent });
      this.pages.push({
        localization: config.localization,
        moduleKey: config.key,
        itemKey: item.key,
        domain: config.domain,
        path: item.path,
        component: item.component,
        matcher,
      });
    }
  }

  matchPath(pathname: string): ModuleMatchResult | undefined {
    for (const record of this.pages) {
      const result = record.matcher(pathname);
      if (result) {
        const domainConfig = this.domains.get(record.domain);
        return {
          record,
          params: result.params,
          domainConfig,
        };
      }
    }
    return undefined;
  }

  getDomainConfig(key: string): DomainConfig | undefined {
    return this.domains.get(key);
  }

  getSidebarRuntimeComponents(): SidebarRuntimeComponent[] {
    return Array.from(this.domains.values())
      .map((domain) => domain.sidebarRuntime)
      .filter((component): component is SidebarRuntimeComponent => Boolean(component));
  }

  list(): string[] {
    return this.pages.map((r) => r.path);
  }

  getSidebarItems(): SidebarItem[] {
    const result: SidebarItem[] = [];

    // Group modules by domain
    const modulesByDomain = new Map<string, ModuleConfig[]>();
    for (const mod of this.modules.values()) {
      const existing = modulesByDomain.get(mod.domain) ?? [];
      existing.push(mod);
      modulesByDomain.set(mod.domain, existing);
    }

    // Build sidebar items from domains (only those with sidebar config)
    const sortedDomains = Array.from(this.domains.values())
      .filter((d) => d.sidebar)
      .sort((a, b) => (a.sidebar!.order ?? 0) - (b.sidebar!.order ?? 0));

    for (const domain of sortedDomains) {
      const modules = modulesByDomain.get(domain.key) ?? [];
      const children = modules
        .filter((mod) => mod.sidebar)
        .sort((a, b) => (a.sidebar!.order ?? 0) - (b.sidebar!.order ?? 0))
        .map((mod): SidebarItem => {
          const moduleChildren = mod.items
            .filter((item) => item.sidebar)
            .sort((a, b) => (a.sidebar!.order ?? 0) - (b.sidebar!.order ?? 0))
            .map((item): SidebarItem => ({
              key: item.key,
              label: item.sidebar!.label,
              icon: item.sidebar!.icon,
              order: item.sidebar!.order,
              path: item.path,
              activePaths: item.sidebar!.activePaths,
              disabled: item.disabled,
            }));

          // If no children with sidebar, use first item's path for the module
          const modulePath =
            moduleChildren.length === 0 && mod.items.length > 0 ? mod.items[0].path : undefined;

          return {
            key: mod.key,
            label: mod.sidebar!.label,
            icon: mod.sidebar!.icon,
            order: mod.sidebar!.order,
            path: modulePath,
            disabled: modulePath ? mod.items[0]?.disabled : undefined,
            children: moduleChildren.length > 0 ? moduleChildren : undefined,
          };
        });

      result.push({
        key: domain.key,
        label: domain.sidebar!.label,
        icon: domain.sidebar!.icon,
        type: "group",
        children: children.length > 0 ? children : undefined,
      });
    }

    return result;
  }
}

/**
 * Global singleton registry instance.
 */
export const moduleRegistry = new ModuleRegistry();

/**
 * Helper to register a domain.
 */
export function registerDomain(config: DomainConfig): void {
  moduleRegistry.registerDomain(config);
}

/**
 * Helper to register modules.
 */
export function registerModule(config: ModuleConfig): void {
  moduleRegistry.register(config);
}
