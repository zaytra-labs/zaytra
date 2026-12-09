import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { generateRuntimeRegistry } from "./config/localization/generate-runtime-registry.mjs";
import { withSentryConfig } from "@sentry/nextjs/config";

generateRuntimeRegistry();

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: resolve(dirname(fileURLToPath(import.meta.url)), ".."),
  // The standalone trace determines the shell's runtime dependencies in the `zaytra` package
  // (`packages/zaytra/scripts/admin-shell.ts`). Next loads TypeScript (and its `source-map-support`)
  // only in development, and `@sentry/nextjs` is fully embedded into the server bundle.
  outputFileTracingExcludes: {
    "*": ["**/node_modules/typescript/**", "**/node_modules/@sentry/nextjs/**"],
  },
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  experimental: {
    // Media accepts files up to 50 MiB; leave room for multipart headers and fields.
    proxyClientMaxBodySize: "64mb",
  },
  typescript: {
    ignoreBuildErrors: process.env.ZAYTRA_SKIP_BUILD_CHECKS === "1",
  },
  transpilePackages: [
    "antd",
    "@ant-design",
    "rc-util",
    "rc-pagination",
    "rc-picker",
    "@rc-component",
  ],
  async redirects() {
    return [
      {
        source: "/",
        destination: "/workspace",
        permanent: false,
      },
    ];
  },
};

export default function configuration(phase: string) {
  const config: NextConfig =
    phase === PHASE_DEVELOPMENT_SERVER
      ? {
          ...nextConfig,
          async rewrites() {
            return {
              beforeFiles: [
                {
                  source: "/graphql",
                  destination:
                    process.env.ADMIN_GRAPHQL_UPSTREAM_URL ?? "http://127.0.0.1:4001/graphql",
                },
              ],
            };
          },
        }
      : nextConfig;
  // The shell is built once for all clients: the Sentry wrapper does not depend on the build env, and
  // the SDK is enabled at runtime via `observability.sentry` from zaytra.yml. Source maps are not
  // uploaded: a prebuilt shell has no client Sentry project.
  return withSentryConfig(config, {
    silent: true,
    telemetry: false,
    sourcemaps: { disable: true },
    release: { create: false, finalize: false },
  });
}
