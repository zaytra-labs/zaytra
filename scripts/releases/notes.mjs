export function parseChangeset(contents) {
  const match = contents.replaceAll("\r\n", "\n").match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  return match ? { frontmatter: match[1], body: match[2] } : null;
}

export function parseReleases(frontmatter) {
  const lines = frontmatter
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
  if (lines.length === 0) {
    return null;
  }

  const releases = [];
  for (const line of lines) {
    const match = line.match(
      /^(?:'([^']+)'|"([^"]+)"|([^'"\s][^:]*?))\s*:\s*(patch|minor|major)\s*(?:#.*)?$/,
    );
    if (!match) {
      return null;
    }
    releases.push({ name: (match[1] ?? match[2] ?? match[3]).trim(), type: match[4] });
  }
  return releases;
}

export const categories = [
  "Breaking changes",
  "Upgrade notes",
  "Security",
  "Added",
  "Improved",
  "Changed",
  "Fixed",
  "Deprecated",
  "Removed",
];

export const platform = "zaytra";
export const cli = "@zaytra/cli";
export const auth = "@zaytra/auth";
export const dirs = {
  [platform]: "packages/zaytra",
  [cli]: "packages/cli",
  [auth]: "packages/auth",
};
export const repository = "https://github.com/zaytra-labs/zaytra";

// The body is Markdown. Keep paragraphs, lists and fenced examples together.
export function sections(body) {
  const result = [];
  let category = "Changed";
  let lines = [];
  let fence;
  function flush() {
    const text = lines.join("\n").trim();
    if (!text.replace(/<!--[\s\S]*?-->/g, "").trim()) {
      throw new Error("Empty release note");
    }
    result.push({ category, text });
    lines = [];
  }
  let heading = false;
  for (const line of body.trim().split("\n")) {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
    if (fence) {
      if (marker?.startsWith(fence) && marker === line.trim()) {
        fence = undefined;
      }
    } else if (marker) {
      fence = marker;
    } else if (/^ {0,3}#{1,3}\s/.test(line)) {
      if (heading || lines.length) {
        flush();
      }
      category = line.replace(/^###\s+/, "").trim();
      if (!categories.includes(category)) {
        throw new Error(`Invalid release heading: ${line}`);
      }
      heading = true;
      continue;
    }
    lines.push(line);
  }
  if (fence) {
    throw new Error("Unclosed code fence in release note");
  }
  flush();
  return result;
}

export function parseNote(id, contents) {
  const parsed = parseChangeset(contents);
  const names = parsed && parseReleases(parsed.frontmatter)?.map((r) => r.name);
  if (
    !names?.length ||
    names.some((n) => !Object.hasOwn(dirs, n)) ||
    new Set(names).size !== names.length
  ) {
    throw new Error(`Invalid changeset: ${id}`);
  }
  // The admin shell of `zaytra` bundles `@zaytra/auth`, and a release is named by the `zaytra`
  // version: every change to `@zaytra/auth` is a change to `zaytra` too.
  if (names.includes(auth) && !names.includes(platform)) {
    throw new Error(`Invalid changeset: ${id} names ${auth} without ${platform}`);
  }
  return { id, packages: names, sections: sections(parsed.body) };
}

export function packageLink(name, version) {
  return `[${name}@${version}](${repository}/releases/tag/${encodeURIComponent(name + "@" + version)})`;
}

export function renderNotes(release, name) {
  const entries = release.entries.filter((entry) => !name || entry.packages.includes(name));
  const parts = [];
  for (const category of categories) {
    const bullets = entries
      .flatMap((entry) => entry.sections)
      .filter((section) => section.category === category)
      .map(({ text }) => (/^[-*] /.test(text) ? text : "- " + text.replace(/\n(?=.)/g, "\n  ")));
    if (bullets.length) {
      parts.push("### " + category + "\n\n" + bullets.join("\n"));
    }
  }
  if (
    name === platform &&
    release.packages[cli] &&
    !entries.some((e) => e.packages.includes(cli))
  ) {
    parts.push("Includes " + packageLink(cli, release.packages[cli]) + ".");
  }
  if (!parts.length) {
    throw new Error(`Missing notes for ${name ?? release.id}`);
  }
  return parts.join("\n\n");
}

export function renderRoot(history) {
  const parts = [
    "# Changelog",
    "[Documentation](https://zaytra.com/docs/) · [GitHub Releases](" + repository + "/releases)",
  ];
  for (const [index, release] of history.entries()) {
    if (release.archive) {
      parts.push(release.archive);
      continue;
    }
    const links = Object.entries(release.packages).map(([name, v]) => packageLink(name, v));
    const previous = history[index + 1];
    if (previous && !previous.archive) {
      links.push(`[Compare](${repository}/compare/zaytra@${previous.id}...zaytra@${release.id})`);
    }
    parts.push("## " + release.id, links.join(" · "), renderNotes(release));
  }
  return parts.join("\n\n") + "\n";
}
