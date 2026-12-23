/**
 * The single contract for reading Zaytra YAML.
 *
 * The runtime and the deployment artifact generator must parse the configuration the same way:
 * the same merge keys, anchors and placeholder syntax. Any divergence leads
 * to a bundle that passes generation and fails at container startup.
 */
import yaml from "js-yaml";

/** Syntax for substituting environment values into the configuration. */
export const PLACEHOLDER_PATTERN = /\$\{([^}]+)\}/g;

/** Parses Zaytra YAML with support for anchors and merge keys (`<<`). */
export function parseConfigYaml(contents: string): unknown {
  return yaml.load(contents);
}

/**
 * Serializes the configuration back to YAML.
 *
 * Anchors are expanded: the artifact is read by deployment tools and by humans,
 * so the value of each key must be visible in place.
 */
export function stringifyConfigYaml(value: unknown): string {
  return yaml.dump(value, { noRefs: true, lineWidth: 100, sortKeys: false });
}

/** Returns the names of all placeholders that occur in configuration strings. */
export function collectPlaceholders(value: unknown): string[] {
  const names = new Set<string>();
  const visit = (node: unknown): void => {
    if (typeof node === "string") {
      for (const match of node.matchAll(PLACEHOLDER_PATTERN)) {
        // A variable with an explicit fallback does not require a mandatory deploy binding.
        if (!match[1].includes(":-")) {
          names.add(match[1]);
        }
      }
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) {
        visit(item);
      }
      return;
    }
    if (node && typeof node === "object") {
      for (const item of Object.values(node)) {
        visit(item);
      }
    }
  };
  visit(value);
  return [...names];
}
