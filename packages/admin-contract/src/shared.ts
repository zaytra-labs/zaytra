/**
 * Shared singletons between the shell and remote modules: the shell provides its instances, and remotes are built
 * with `import: false` and do not bundle their own copies. Subpaths are listed separately: in Apollo 4 the hooks live in
 * `@apollo/client/react`, and a copy of the subpath in a remote would not see the shell context. The list is public
 * API: `zaytra admin build` and the shell take it from here, and the shell registers the same modules.
 */
// Imports without `.js`: unlike `schema.ts`, this module is also imported by the shell, and Turbopack
// does not resolve `./x.js` to `./x.ts` in sources with `moduleResolution: bundler`. tsx and esbuild
// resolve both forms.
import { ADMIN_SDK_VERSION } from "./descriptor";
import { ADMIN_SHARED_PACKAGE_VERSIONS } from "./generated/shared-versions";

export const ADMIN_SHARED_MODULES = [
  "react",
  "react-dom",
  "antd",
  "antd-style",
  "@ant-design/cssinjs",
  "@apollo/client",
  "@apollo/client/react",
  "ag-grid-react",
  "ag-grid-community",
  "react-intl",
  "react-hook-form",
  "zaytra/admin",
] as const;

export type AdminSharedModule = (typeof ADMIN_SHARED_MODULES)[number];

/** Package of a shared module: `@apollo/client/react` → `@apollo/client`. */
export function sharedPackageName(module: string): string {
  const parts = module.split("/");
  return module.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0]!;
}

/**
 * Versions of the shell's shared modules: the installed package versions (generated from `admin/node_modules`
 * by `yarn --cwd admin shared:generate`), and the SDK version for `zaytra/admin`.
 */
export const ADMIN_SHARED_VERSIONS: Readonly<Record<AdminSharedModule, string>> =
  Object.fromEntries(
    ADMIN_SHARED_MODULES.map((module) => [
      module,
      module === "zaytra/admin"
        ? ADMIN_SDK_VERSION
        : ADMIN_SHARED_PACKAGE_VERSIONS[
            sharedPackageName(module) as keyof typeof ADMIN_SHARED_PACKAGE_VERSIONS
          ],
    ]),
  ) as Record<AdminSharedModule, string>;
