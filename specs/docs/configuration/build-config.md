---
tags:
  - architecture
  - configuration
  - build
related:
  - specs/docs/architecture/overview
  - specs/docs/configuration/bootstrap-config
  - specs/docs/configuration/drizzle-config
---

# Build configuration

## Purpose

`zaytra build` builds services and Apps. A unit has no build configuration files: the CLI discovers
units by their structure and derives the entry, the output directory and the assets from it.

| Unit    | Marker                           | Entry            | Built entry  |
| ------- | -------------------------------- | ---------------- | ------------ |
| service | `services/<name>/src/runtime.ts` | `src/runtime.ts` | `runtime.js` |
| App     | `apps/<code>/app.manifest.ts`    | `src/index.ts`   | `index.js`   |

The App code is the directory name: `app.manifest.ts` exports exactly one manifest with that code,
otherwise the build fails. `bootstrap` (`services/bootstrap/src/main.ts`) is not a unit and is built
only in the framework monorepo.

New `defineService` services are discovered by `services/<name>/src/`; their `service.ts` is
optional. The presence of `service.ts` selects the new format, even if a handwritten `runtime.ts`
remains. The CLI generates `src/generated/runtime.ts`, `#service` and the declaration before type
checks and the build. Lazy components and workflows are built into separate chunks. Details of the
conventions and the freshness check are in [[specs/docs/packages/service-framework/README]].

## Framework monorepo and customer project

The CLI detects the mode from the project root (the directory of `zaytra.yml`): the monorepo root
contains `packages/zaytra`.

|                   | Framework monorepo                     | Customer project                             |
| ----------------- | -------------------------------------- | -------------------------------------------- |
| unit build dir    | `<unit>/dist/`                         | `.zaytra/build/{services,apps}/<name>/`      |
| unit manifest     | `.zaytra/build/platform.json`          | `.zaytra/build/project.json`                 |
| core in unit code | `@zaytra/*`                            | `zaytra/*`                                   |
| external deps     | all packages are external              | project `dependencies` and peers of `zaytra` |
| extra stages      | prettier, packages, bootstrap, gateway | —                                            |

In a customer project, the build rejects imports of `@zaytra/*` and `@dbos-inc/*`, any package that
is not declared in the project `dependencies` and is not a peer of the `zaytra` package, and
bundling of libraries that need a single instance per process. A service or App named like a
platform unit is an error before the build. `project.json` has the `platform.json` format without
the `graphql` field and lists the built units: after `zaytra build -s <unit>`, unbuilt units are not
included in the manifest, and the CLI names them in a warning. In the monorepo, `platform.json`
requires all units to be built.

## Assets by convention

| Source in the unit                      | Result               | Read by             |
| --------------------------------------- | -------------------- | ------------------- |
| `src/api/graphql-admin/schema/**`       | `schema/**`          | subgraph server     |
| shared SDL (foundation, reference-data) | `schema/__shared__/` | subgraph server     |
| `migrations/**`                         | `migrations/**`      | `zaytra db migrate` |

Paths are relative to the unit build directory. Migrations of all services and Apps are located in
`migrations/domains/**/*.sql`; the build preserves nested SQL files, because `node-pg-migrate` uses
a recursive glob.

## How it works

1. `zaytra build` checks formatting (monorepo only), ESLint and types;
2. in the monorepo it builds the packages; then Apps and services, and in the monorepo also
   bootstrap;
3. bundles the unit entry with esbuild and copies the assets by convention;
4. writes the unit manifest: `platform.json` in the monorepo, `project.json` for a customer.

TypeScript sources that the CLI reads during the build (`app.manifest.ts`, `runtime-declaration.ts`,
`filters.codegen.ts`, `src/api/openapi.ts`) are loaded via tsx.

## Admin UI

The runtime image additionally builds `admin/` with a separate Next.js build, because Admin uses its
own lockfile and is not part of the root Yarn workspaces. The output is produced in `standalone`
mode; `.next/static` and `public` are also copied into the runtime image.

`deploy/images/runtime.Dockerfile` separates dependency installation, the backend build, the Admin
build, preparation of production dependencies and the final runtime. The installation layer depends
on manifests, the lockfile, Yarn settings and patches; a source change does not require
reinstalling. Yarn archives are kept in BuildKit cache mounts. Installation and the production focus
forbid lockfile changes. Admin uses a separate dependency layer; a change to its sources does not
rebuild the backend.

Production dependencies are installed via `yarn workspaces focus --production` in a separate stage
from manifests, the root lockfile, Yarn settings and patches. This stage does not inherit the
`node_modules` or sources of the build stage. The final image inherits this stage without copying
the installed tree, preserving nested `node_modules` and relative workspace links. OS compilers are
installed and removed in the same RUN as the build of native dependencies, so they are not kept in a
separate image layer. Yarn files needed only for installation are removed after it completes.

The image targets CPU: `ONNXRUNTIME_NODE_INSTALL=skip` is set in all stages. For the
`onnxruntime-node` in use, this disables the additional CUDA/TensorRT download from NuGet; the CPU
libraries included in the npm package are kept. The other dependency install scripts still run.

The packaging stage reads the backend through a read-only BuildKit mount and collects only
artifacts, configuration and resources into `/runtime`. It does not copy `node_modules`, so an
intermediate full copy of dependencies in `/runtime` is no longer created. Caches and the separate
Admin dependencies still take up space during the build. CI prints free space and inodes before and
after the build, including a failed run, and the production dependency installation prints the size
of the root `node_modules`.

DBOS Transact lives in the monorepo as the `packages/dbos/*` packages (`sdk`, `otel`,
`drizzle-datasource`, `knex-datasource`). The Dockerfile includes their manifests in the dependency
installation together with the other packages, their sources in the backend build, and the built
artifacts and `packages/dbos/LICENSE` in the runtime.

The root `yarn.lock` and the separate `admin/yarn.lock` remain in the Docker context.

The runtime image calls `zaytra build` with the `--no-typecheck`, `--no-prettier` and `--no-eslint`
flags. Admin is built with `ZAYTRA_SKIP_BUILD_CHECKS=1`, so Next.js does not run a separate type
check. Formatting, lint and type-check must run as separate CI jobs before the image build.

The final image contains the production dependencies of bootstrap, the migration CLI and federation,
the built `dist` with resources and migrations, `package.json`, the composed supergraph schema from
`.zaytra/build/` and the standalone Admin. Nested `node_modules` and relative workspace symlinks are
preserved. The gateway loads TypeScript configurations and plugins at startup, so these files are
included explicitly.

Service and package sources, test trees, OS compilers and the Admin source tree are not copied. The
production graph of the CLI still includes the build and codegen tools declared in its
`dependencies`: the Dockerfile does not remove transitive dependencies manually. The gateway and the
migration CLI are started directly via Node.js; global npm, Yarn and Corepack are removed from the
final image.

The same Node.js 22 / Debian Bookworm base image is used for building and running and is pinned by
digest via `NODE_IMAGE`. The digest must be updated regularly when security fixes are released;
pinning the base image does not pin the versions of packages from the Debian apt repositories. The
process runs as UID/GID `1000:1000`, and the code is owned by root. The Next.js cache
`/app/admin/.next/standalone/admin/.next/cache` is writable; with a read-only root filesystem, it
and `/tmp` must be provided as separate writable mounts.

By default PID 1 is Tini and the stop signal is `SIGTERM`. The orchestrator must allow time for
child processes to exit and for workflows to drain; the generated Swarm stack sets 120 seconds. The
healthcheck is defined in the deployment for the specific role and its `health_port`: there is no
universal Dockerfile healthcheck, because the same image runs the backend, gateway, Admin and
migrations. Swarm overrides the entrypoint with its own launcher, so Tini applies to running with
the image entrypoint.

`admin/` is part of the Docker build context. A change to Admin produces a new digest of the single
Zaytra runtime image. A separate mutable frontend artifact or replacing Admin via a volume is not
supported. Local secrets, dependencies, caches and previously built files are excluded via
`deploy/images/runtime.Dockerfile.dockerignore`.

## Where it is used

**During the build** — `zaytra build` uses `entryPoint` and `outFile`.

**During bootstrap** — the service is loaded from the built bundle.

## See also

- [[specs/docs/configuration/bootstrap-config]] — Runtime configuration
- [[specs/docs/configuration/drizzle-config]] — Migration generation
- [[specs/docs/architecture/overview]] — Technology stack overview

The circular import check analyzes Zaytra sources. The compiled DBOS `packages/dbos/*/dist` is
excluded in the same way as `node_modules`: its internal cycles are not part of the service source
graph. The cycle check in `services/` and `packages/` is kept.
