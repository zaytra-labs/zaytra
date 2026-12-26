import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { check, history as loadHistory, versions } from "./history.mjs";
import { auth, cli, platform, renderNotes, repository } from "./notes.mjs";

function verifyChannel(name, version, data) {
  const tag = version.includes("-") ? "beta" : "latest";
  const actual = data["dist-tags"][tag];
  if (actual !== version) {
    throw new Error(`Expected ${name}@${tag} to resolve to ${version}, got ${actual}`);
  }
}

export function verifyTags(current, registry, warn = console.warn) {
  for (const [name, version] of Object.entries(current)) {
    const data = registry[name];
    verifyChannel(name, version, data);
    const latest = data["dist-tags"].latest;
    if (
      latest !== version &&
      !Object.keys(data.versions).some((v) => !v.includes("-") && !v.startsWith("0.0."))
    ) {
      warn(
        `::warning title=Stale npm latest::${name}@latest resolves to ${latest} while beta is ${version}. Check npm dist-tag permissions.`,
      );
    }
  }
}

// Retry reads only. A successful publish may reach registry replicas at different times.
export async function readRegistry(name, expected, channelVersion, request = fetch, wait = sleep) {
  const delays = [2000, 4000, 8000, 16000, 30000];
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await request("https://registry.npmjs.org/" + name.replace("/", "%2f"), {
        signal: AbortSignal.timeout(30000),
        cache: "no-store",
      });
      if (!result.ok) {
        throw new Error("npm registry: " + result.status);
      }
      const data = await result.json();
      for (const version of expected) {
        if (!data.versions[version]) {
          throw new Error(`Missing npm package ${name}@${version}`);
        }
      }
      if (channelVersion) {
        verifyChannel(name, channelVersion, data);
      }
      return data;
    } catch (error) {
      if (attempt === delays.length) {
        throw error;
      }
      console.warn(`Retrying npm metadata for ${name} in ${delays[attempt]} ms: ${error.message}`);
      await wait(delays[attempt]);
    }
  }
}

// Apply the website spelling to prose without editing published manifests or API names.
function websiteRelease(source) {
  const release = structuredClone(source);
  const prose = (text) =>
    text.replace(/`[^`]*`|(?<![\w-])Zaytra(?![\w-])/g, (word) =>
      word === "Zaytra" ? platform : word,
    );
  if (release.archive) {
    release.archive = prose(release.archive);
  } else {
    for (const entry of release.entries) {
      for (const section of entry.sections) section.text = prose(section.text);
    }
  }
  return release;
}

// Do not export a partial release, even if the first package already has a GitHub release.
export function published(history, registry, github) {
  const dates = new Map(
    github.filter((r) => !r.draft && r.published_at).map((r) => [r.tag_name, r.published_at]),
  );
  return history.map((source) => {
    const r = websiteRelease(source);
    const publishedAt = Object.entries(r.packages).map(([name, v]) => {
      const tag = name + "@" + v;
      if (!registry[name].versions[v]) {
        throw new Error("Missing npm package " + tag);
      }
      // The first public version predates GitHub releases.
      const date = r.archive ? registry[name].time[v] : dates.get(tag);
      if (!date) {
        throw new Error("Missing release date for " + tag);
      }
      return Date.parse(date);
    });
    const url = r.archive
      ? repository + "/blob/main/CHANGELOG.md"
      : repository + "/releases/tag/" + encodeURIComponent(platform + "@" + r.id);
    return {
      ...r,
      publishedAt: new Date(Math.max(...publishedAt)).toISOString(),
      url,
      markdown: r.archive ?? renderNotes(r),
    };
  });
}

const escape = (text) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
export function rss(releases) {
  const items = releases.map(
    (r) =>
      `<item><title>${platform} ${r.id}</title><link>${escape(r.url)}</link><guid isPermaLink="false">zaytra@${r.id}</guid><pubDate>${new Date(r.publishedAt).toUTCString()}</pubDate><description>${escape(escape(r.markdown).replaceAll("\n", "<br>"))}</description></item>`,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>${platform} releases</title><link>https://zaytra.com/docs/project/changelog/</link><description>Platform and CLI release notes</description>
${items.join("\n")}
</channel></rss>\n`;
}

// A new workspace can exist before its first public release. Production still
// verifies every current package, even when its manifest is missing.
export function feedPackages(manifests, current) {
  return [platform, cli, auth].filter(
    (name) => current?.[name] || manifests.some((release) => release.packages[name]),
  );
}

async function buildSite() {
  check();
  const manifests = loadHistory();
  const current = process.argv.includes("--production") ? versions() : undefined;
  if (current && manifests[0].id !== current.zaytra) {
    throw new Error("Missing current release manifest");
  }
  const registry = {};
  await Promise.all(
    feedPackages(manifests, current).map(async (name) => {
      const expected = manifests.map((r) => r.packages[name]).filter(Boolean);
      registry[name] = await readRegistry(name, expected, current?.[name]);
    }),
  );
  const github = execFileSync(
    "gh",
    [
      "api",
      "--paginate",
      "repos/zaytra-labs/zaytra/releases?per_page=100",
      "--jq",
      ".[] | [.tag_name,.published_at,.draft] | @json",
    ],
    { encoding: "utf8" },
  );
  const records = github
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [tag_name, published_at, draft] = JSON.parse(line);
      return { tag_name, published_at, draft };
    });
  const releases = published(manifests, registry, records);
  if (current) {
    verifyTags(current, registry);
  }
  const out = ".zaytra/releases";
  mkdirSync(out, { recursive: true });
  writeFileSync(
    join(out, "changelog.json"),
    JSON.stringify({ schemaVersion: 1, releases }, null, 2) + "\n",
  );
  const { writePages } = await import("./pages.mjs");
  writePages(out, releases);
  writeFileSync(join(out, "changelog", "rss.xml"), rss(releases));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await buildSite();
}
