import { defineConfig } from "vitest/config";
import { resolve } from "path";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    reporters: ["default", resolve(import.meta.dirname, "../scripts/test-results/vitest.mjs")],
    include: ["**/*.test.ts", "**/*.test.tsx"],
    // `.next/standalone` contains a copy of the sources after `next build`.
    exclude: ["node_modules", ".next*/**"],
  },
  resolve: {
    alias: {
      "@": resolve(__dirname, "./src"),
      "zaytra/admin": resolve(__dirname, "./src/sdk/index.ts"),
      "@zaytra/admin-contract/password": resolve(
        __dirname,
        "../packages/admin-contract/src/password.ts",
      ),
      "@zaytra/admin-contract/descriptor": resolve(
        __dirname,
        "../packages/admin-contract/src/descriptor.ts",
      ),
      "@zaytra/rbac/operator": resolve(__dirname, "../packages/rbac/src/operator.ts"),
      "@zaytra/graphql-global-id/core": resolve(
        __dirname,
        "../packages/graphql-global-id/src/core.ts",
      ),
      "@zaytra/graphql-global-id/codec": resolve(
        __dirname,
        "../packages/graphql-global-id/src/idCodec.ts",
      ),
      "@zaytra/drizzle-query/limits": resolve(
        __dirname,
        "../packages/drizzle-query/src/limits/index.ts",
      ),
    },
  },
});
