// Run from a trusted checkout during the website build, with a verified release artifact.
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export function applyWebsite(site, artifact) {
  const content = join(site, "src/content");
  const pagesFile = join(content, "docs-pages.json");
  const pageFile = join(content, "docs/project--changelog.html");
  const pages = JSON.parse(readFileSync(pagesFile, "utf8"));
  const meta = pages.find((page) => page.slug === "project/changelog");
  const original = readFileSync(pageFile, "utf8");
  const boundary = original.indexOf('<h2 class="dh2" id="policy">');
  const policy = meta?.toc.findIndex((item) => item.id === "policy");
  if (!meta || policy < 0 || boundary < 0) {
    throw new Error("Cannot locate the website changelog policy and navigation");
  }
  const { toc, html } = JSON.parse(readFileSync(join(artifact, "docs.json"), "utf8"));
  if (!toc?.length || !html) {
    throw new Error("Empty changelog artifact");
  }
  meta.toc = [...toc, ...meta.toc.slice(policy)];
  for (const name of ["changelog", "changelog.json"]) {
    cpSync(join(artifact, name), join(site, "public", name), { recursive: true });
  }
  writeFileSync(pageFile, html + "\n" + original.slice(boundary));
  writeFileSync(pagesFile, JSON.stringify(pages, null, 2) + "\n");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , site, artifact] = process.argv;
  if (!site || !artifact) {
    throw new Error("Expected website build directory and release artifact directory");
  }
  applyWebsite(site, artifact);
}
