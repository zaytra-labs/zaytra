import assert from "node:assert/strict";
import { test } from "node:test";
import { assess, parseAudit, parseImageScan, validateExceptions } from "./audit.mjs";

const line = JSON.stringify({
  value: "example",
  children: {
    ID: 1234,
    Issue: "Example advisory",
    URL: "https://github.com/advisories/GHSA-aaaa-bbbb-cccc",
    Severity: "high",
    "Tree Versions": ["1.0.0"],
  },
});
const exception = {
  id: "GHSA-aaaa-bbbb-cccc",
  package: "example",
  severity: "high",
  owner: "platform-operations",
  reason: "The affected function is not used",
  approvedOn: "2026-12-01",
  expiresOn: "2026-12-31",
};

test("reads advisories and rejects unreadable output", () => {
  const [finding] = parseAudit(`${line}\n`, ".");
  assert.equal(finding.id, "GHSA-aaaa-bbbb-cccc");
  assert.equal(finding.severity, "high");
  assert.deepEqual(parseAudit("", "."), []);
  const clean = `{"type":"info","name":1,"displayName":"YN0001","indent":"","data":"No audit suggestions"}\n`;
  assert.deepEqual(parseAudit(clean, "."), []);
  assert.throws(() => parseAudit("Internal Error", "."), /Cannot read the audit/);
  assert.throws(() => parseAudit("{}", "."), /Unexpected audit entry/);
});

test("an exception works for its advisory until it expires", () => {
  const findings = parseAudit(line, ".");
  const on = (date) => assess(findings, [exception], Date.parse(date));
  assert.equal(on("2026-12-31T12:00:00Z").accepted.length, 1);
  assert.equal(on("2027-01-01T00:00:00Z").failed.length, 1);
  assert.equal(assess(findings, [{ ...exception, package: "other" }], 0).failed.length, 1);
});

test("reads an image scan once per package version", () => {
  const match = {
    vulnerability: {
      id: "GHSA-aaaa-bbbb-cccc",
      severity: "High",
      dataSource: "https://example.test",
    },
    artifact: { name: "example", version: "1.0.0" },
  };
  const findings = parseImageScan({ matches: [match, match] });
  assert.equal(findings.length, 1);
  const now = Date.parse("2026-12-15");
  assert.equal(assess(findings, [], now).failed.length, 1);
  assert.equal(assess(findings, [exception], now).accepted.length, 1);
  assert.throws(() => parseImageScan({}), /no list of matches/);
});

test("an exception needs an owner, a reason and a short term", () => {
  validateExceptions([exception]);
  assert.throws(() => validateExceptions([{ ...exception, owner: " " }]), /owner and reason/);
  assert.throws(
    () => validateExceptions([{ ...exception, expiresOn: "2027-02-01" }]),
    /within 30 days/,
  );
  assert.throws(
    () => validateExceptions([{ ...exception, severity: "critical" }]),
    /within 14 days/,
  );
  assert.throws(() => validateExceptions([{ ...exception, expiresOn: "never" }]), /YYYY-MM-DD/);
  assert.throws(
    () => validateExceptions([{ ...exception, approvedOn: "12/01/2026" }]),
    /YYYY-MM-DD/,
  );
  assert.throws(() => validateExceptions([exception, exception]), /listed twice/);
});
