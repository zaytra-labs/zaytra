import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import MarkdownIt from "markdown-it";
import { auth, cli, platform, renderNotes, packageLink } from "./notes.mjs";

const md = new MarkdownIt({ html: false });
md.disable("image");
const date = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" });

function page(title, body) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} | ${platform}</title><link rel="alternate" type="application/rss+xml" href="/changelog/rss.xml">
<style>
:root{color-scheme:light dark;font:17px/1.65 system-ui,sans-serif}
body{max-width:48rem;margin:auto;padding:3rem 6vw;overflow-wrap:anywhere}
nav,small{font-size:.875rem}nav{display:flex;gap:1.2rem;align-items:center}nav a:first-child{margin-right:auto;font-size:1.2rem;font-weight:700}
a{color:inherit;text-underline-offset:.2em}h1{font-size:clamp(2rem,7vw,3rem);letter-spacing:-.05em}
article{border-top:1px solid #8886;padding:1.5rem 0}h2,h3{letter-spacing:-.025em}h2{margin-bottom:0}li{margin:.5rem 0}
code,pre{font-size:.9em;background:#8882;border-radius:4px;padding:.1em .3em}pre{overflow:auto;padding:1rem}
details{margin-top:1rem}summary{cursor:pointer}ul{padding-left:1.4rem}
</style></head><body><nav><a href="/">${platform}</a><a href="/docs/">Docs</a><a href="/changelog/">Changelog</a><a href="/changelog/rss.xml">RSS</a></nav>
<main><h1>${title}</h1>${body}</main></body></html>\n`;
}

export function writePages(out, releases) {
  const root = join(out, "changelog");
  const toc = [];
  const docs = [];
  const cards = [];
  const filters = [
    [platform, "platform", "Platform"],
    [cli, "cli", "CLI"],
    [auth, "auth", "Auth"],
  ];
  const byPackage = new Map(filters.map(([name]) => [name, []]));
  const navigation =
    '<nav aria-label="Filter by package"><a href="/changelog/">All releases</a><a href="/changelog/platform/">Platform</a><a href="/changelog/cli/">CLI</a><a href="/changelog/auth/">Auth</a></nav>';
  for (const r of releases) {
    const url = "/changelog/" + r.id + "/";
    const dir = join(root, r.id);
    mkdirSync(dir, { recursive: true });
    const day = date.format(new Date(r.publishedAt));
    const links = r.archive
      ? "[Original changelog](" + r.url + ")"
      : Object.entries(r.packages)
          .map(([name, v]) => packageLink(name, v))
          .join(" · ");
    const meta = `<small>${day} · ${md.renderInline(links)}</small>`;
    const html = md.render(r.markdown.replace(/^## .*\n/, ""));
    writeFileSync(join(dir, "index.html"), page(platform + " " + r.id, meta + html));
    const notes = r.archive
      ? "<details><summary>First public release</summary>" + html + "</details>"
      : html;
    const card = (body) => `<article><h2><a href="${url}">${r.id}</a></h2>${meta}${body}</article>`;
    cards.push(card(notes));
    for (const [name] of filters) {
      if (r.packages[name]) {
        byPackage.get(name).push(card(r.archive ? notes : md.render(renderNotes(r, name))));
      }
    }
    const id = r.archive ? "first" : r.id.replace(/^0\.1\.0-beta\./, "beta-").replaceAll(".", "-");
    const text = r.id + " · " + day;
    toc.push({ id, text });
    docs.push(
      `<h2 class="dh2" id="${id}"><a href="${url}">${text}</a></h2>` +
        notes
          .replaceAll("<ul>", '<ul class="dl">')
          .replaceAll("<h3>", '<h3 class="dh3">')
          .replaceAll("<p>", '<p class="dp">'),
    );
  }
  writeFileSync(join(root, "index.html"), page("Changelog", navigation + cards.join("\n")));
  for (const [name, path, title] of filters) {
    mkdirSync(join(root, path), { recursive: true });
    writeFileSync(
      join(root, path, "index.html"),
      page(title + " releases", navigation + byPackage.get(name).join("\n")),
    );
  }
  writeFileSync(
    join(out, "docs.json"),
    JSON.stringify({ toc, html: docs.join("\n") }, null, 2) + "\n",
  );
}
