import { applyWebsite } from "./apply-website.mjs";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { history, read, json } from "./history.mjs";
import { renderNotes } from "./notes.mjs";
import { writePages } from "./pages.mjs";

test("static pages, package filters and docs keep the same release and escape raw HTML", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "zaytra-notes-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const release = history().find((item) => item.id === "0.1.0-beta.4");
  const item = {
    ...release,
    publishedAt: "2026-12-11T18:37:32Z",
    markdown: renderNotes(release) + "\n\n<script>alert(1)</script>",
  };
  writePages(dir, [item]);
  const page = (path) => read(join(dir, "changelog", path, "index.html"));
  assert.match(page(""), /href="\/changelog\/0.1.0-beta.4\/"/);
  assert.ok(page(item.id).includes(`<title>zaytra ${item.id} | zaytra</title>`));
  assert.ok(page(item.id).includes(`<h1>zaytra ${item.id}</h1>`));
  assert.ok(page("").includes('<a href="/">zaytra</a>'));
  assert.match(page("platform"), /SMTP connection IDs/);
  assert.doesNotMatch(page("cli"), /SMTP connection IDs/);
  assert.doesNotMatch(page(item.id), /<script>/);
  const docs = json(join(dir, "docs.json"));
  assert.equal(docs.toc[0].id, "beta-4");
  assert.match(docs.html, /Upgrade notes/);
});

test("website imports are repeatable and preserve navigation", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "zaytra-web-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const content = join(dir, "src/content");
  mkdirSync(join(content, "docs"), { recursive: true });
  mkdirSync(join(dir, "changelog"));
  writeFileSync(join(dir, "changelog.json"), "{}");
  writeFileSync(
    join(dir, "docs.json"),
    JSON.stringify({ html: "New releases", toc: [{ id: "new" }] }),
  );
  const pages = join(content, "docs-pages.json");
  const page = join(content, "docs/project--changelog.html");
  writeFileSync(
    pages,
    JSON.stringify([{ slug: "project/changelog", toc: [{ id: "old" }, { id: "policy" }] }]),
  );
  const tail = '<h2 class="dh2" id="policy">Policy</h2><nav>Next</nav>';
  writeFileSync(page, "Old releases" + tail);
  applyWebsite(dir, dir);
  applyWebsite(dir, dir);
  assert.deepEqual(json(pages)[0].toc, [{ id: "new" }, { id: "policy" }]);
  assert.equal(read(page), "New releases\n" + tail);
});
