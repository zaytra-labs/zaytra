// Checks production dependencies of both lockfiles against the npm advisory database, or the result
// of an image scan by Grype.
//
//   node scripts/security/audit.mjs [--image <grype.json>] [--report <file>]
//
// High and critical advisories fail the check unless `exceptions.json` has a valid exception.
// An exception has an owner, a reason and an expiry date, and it stops working after that date.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const LOCKFILES = [".", "admin"];
/** Longest exception in days by severity. */
const LIMIT_DAYS = { critical: 14, high: 30 };
const DAY = 86_400_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The GitHub advisory ID, so that one exception covers a lockfile and the image built from it. */
function advisoryId(url, fallback) {
  return /GHSA(?:-[0-9a-z]{4}){3}/.exec(url)?.[0] ?? String(fallback);
}

/** One entry per advisory from the NDJSON output of `yarn npm audit --json`. */
export function parseAudit(output, lockfile) {
  return output
    .split("\n")
    .filter((line) => line.trim())
    .flatMap((line) => {
      let entry;
      try {
        entry = JSON.parse(line);
      } catch {
        throw new Error(`Cannot read the audit of ${lockfile}: ${line.slice(0, 200)}`);
      }
      // Yarn reports a clean lockfile as an info line, for example "No audit suggestions".
      if (entry.type === "info") {
        return [];
      }
      const advisory = entry.children;
      if (!entry.value || !advisory?.ID || !advisory.Severity) {
        throw new Error(`Unexpected audit entry in ${lockfile}: ${line.slice(0, 200)}`);
      }
      return {
        lockfile,
        package: entry.value,
        id: advisoryId(String(advisory.URL ?? ""), advisory.ID),
        severity: String(advisory.Severity).toLowerCase(),
        title: String(advisory.Issue ?? ""),
        url: String(advisory.URL ?? ""),
        versions: advisory["Tree Versions"] ?? [],
      };
    });
}

/** One entry per vulnerable package from the JSON report of Grype. */
export function parseImageScan(report) {
  if (!Array.isArray(report?.matches)) {
    throw new Error("The image scan has no list of matches");
  }
  const findings = new Map();
  for (const { vulnerability, artifact } of report.matches) {
    const finding = {
      lockfile: "image",
      package: artifact.name,
      id: vulnerability.id,
      severity: String(vulnerability.severity).toLowerCase(),
      title: vulnerability.id,
      url: vulnerability.dataSource ?? "",
      versions: [artifact.version],
    };
    findings.set([finding.id, finding.package, artifact.version].join(" "), finding);
  }
  return [...findings.values()];
}

/** Rejects incomplete, too long and duplicate exceptions, so the file cannot hide a finding. */
export function validateExceptions(exceptions) {
  const seen = new Set();
  for (const item of exceptions) {
    const { id, package: name, severity, owner, reason, approvedOn, expiresOn } = item;
    if (![id, name, owner, reason].every((value) => typeof value === "string" && value.trim())) {
      throw new Error(`Exception ${id ?? "without id"} needs id, package, owner and reason`);
    }
    if (!(severity in LIMIT_DAYS)) {
      throw new Error(`Exception ${id} needs severity high or critical`);
    }
    if (!DATE.test(approvedOn) || !DATE.test(expiresOn)) {
      throw new Error(`Exception ${id} needs approvedOn and expiresOn as YYYY-MM-DD`);
    }
    const days = (Date.parse(expiresOn) - Date.parse(approvedOn)) / DAY;
    if (!(days > 0 && days <= LIMIT_DAYS[severity])) {
      throw new Error(
        `Exception ${id} must expire within ${LIMIT_DAYS[severity]} days of approval`,
      );
    }
    const key = `${id} ${name}`;
    if (seen.has(key)) {
      throw new Error(`Exception ${id} for ${name} is listed twice`);
    }
    seen.add(key);
  }
}

/** Findings that fail the check, and the accepted ones. */
export function assess(findings, exceptions, now = Date.now()) {
  const accepted = [];
  const failed = [];
  for (const finding of findings.filter(({ severity }) => severity in LIMIT_DAYS)) {
    const exception = exceptions.find(
      (item) =>
        item.id === finding.id &&
        item.package === finding.package &&
        item.severity === finding.severity &&
        now < Date.parse(item.expiresOn) + DAY,
    );
    (exception ? accepted : failed).push(finding);
  }
  return { accepted, failed };
}

function audit(lockfile) {
  const result = spawnSync(
    "yarn",
    ["npm", "audit", "--all", "--recursive", "--environment", "production", "--json"],
    { cwd: join(root, lockfile), encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  const findings = parseAudit(result.stdout ?? "", lockfile);
  // Yarn exits with 1 when it finds advisories. Without findings a failure means no answer.
  if (result.error || (result.status !== 0 && findings.length === 0)) {
    throw new Error(`The audit of ${lockfile} gave no result: ${result.error ?? result.stderr}`);
  }
  return findings;
}

function main(argv) {
  const { image, report } = parseArgs({
    args: argv,
    options: { image: { type: "string" }, report: { type: "string" } },
  }).values;
  const exceptions = JSON.parse(
    readFileSync(join(root, "scripts/security/exceptions.json"), "utf8"),
  );
  validateExceptions(exceptions);
  const findings = image
    ? parseImageScan(JSON.parse(readFileSync(image, "utf8")))
    : LOCKFILES.flatMap(audit);
  const { accepted, failed } = assess(findings, exceptions);
  if (report) {
    writeFileSync(
      report,
      `${JSON.stringify({ checkedAt: new Date().toISOString(), findings, accepted, failed }, null, 2)}\n`,
    );
  }
  for (const { lockfile, package: name, severity, title, url } of failed) {
    console.error(`${severity} ${name} (${lockfile}): ${title} ${url}`);
  }
  console.log(
    `${findings.length} advisories, ${accepted.length} accepted, ${failed.length} failed`,
  );
  if (failed.length) {
    process.exitCode = 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
