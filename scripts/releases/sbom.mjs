import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// A build on one supported Node.js version cannot detect an unsupported major elsewhere
// in the advertised range. npm records even platform-specific optional binaries in the lock.
function checkNodeRange(name, packages) {
  // Evidence readers can run before workspace dependencies are installed.
  const { subset } = createRequire(import.meta.url)("semver");
  const range = packages["node_modules/" + name]?.engines?.node;
  if (!range) throw new Error("Missing Node.js engine range for " + name);
  for (const [path, dependency] of Object.entries(packages)) {
    const required = dependency.engines?.node;
    if (dependency.optional || !required) continue;
    if (!subset(range, required)) {
      throw new Error(
        `${name} declares Node.js ${range}, but ${path}@${dependency.version} requires ${required}`,
      );
    }
  }
}

/** Check the installed tree. A lockfile alone can miss incompatible optional peers. */
export function sbom(sources, { candidate, execute = execFileSync } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "zaytra-sbom-"));
  const npm = (args) =>
    execute("npm", args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  try {
    writeFileSync(join(cwd, "package.json"), '{"name":"sbom","version":"0.0.0","private":true}');
    npm([
      "install",
      ...sources,
      "--package-lock",
      "--no-package-lock-only",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      "--engine-strict",
    ]);
    if (candidate) {
      const lock = JSON.parse(readFileSync(join(cwd, "package-lock.json"), "utf8"));
      checkNodeRange(candidate, lock.packages);
    }
    const bill = npm(["sbom", "--no-package-lock-only", "--sbom-format", "cyclonedx"]);
    const data = JSON.parse(bill);
    if (data.bomFormat !== "CycloneDX" || !data.components?.length) {
      throw new Error("Missing CycloneDX components for " + sources.join(", "));
    }
    return bill;
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [candidate, ...sources] = process.argv.slice(2);
  if (!candidate || !sources.length) throw new Error("Expected a candidate name and archives");
  sbom(sources, { candidate });
}
