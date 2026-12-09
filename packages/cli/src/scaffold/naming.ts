/**
 * The unit name is kebab-case: it is also the directory, the service name in `zaytra.yml`, the App code and the URL segment
 * of the admin module. The other name forms are derived from it for templates.
 */
const UNIT_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

export function assertUnitName(kind: string, name: string): void {
  if (!UNIT_NAME.test(name)) {
    throw new Error(
      `Invalid ${kind} name "${name}": use kebab-case of lowercase letters and digits, for example "billing" or "crm-sync"`,
    );
  }
}

/** Unit template variables: `billing-sync` → `BillingSync`, `billingSync`, `billing_sync`. */
export function unitVariables(name: string): Record<string, string> {
  const words = name.split("-");
  const pascal = words.map((word) => word[0]!.toUpperCase() + word.slice(1)).join("");
  return {
    name,
    Name: pascal,
    nameCamel: pascal[0]!.toLowerCase() + pascal.slice(1),
    name_: words.join("_"),
    title: words.map((word) => word[0]!.toUpperCase() + word.slice(1)).join(" "),
  };
}

/** Project npm package name: the last directory segment, without invalid characters. */
export function packageName(directoryName: string): string {
  const name = directoryName
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[._-]+|[._-]+$/g, "");
  if (!name) {
    throw new Error(`Cannot derive a package name from "${directoryName}"`);
  }
  return name;
}
