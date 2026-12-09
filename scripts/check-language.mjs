#!/usr/bin/env node
// Fails when the repository contains letters from a non-Latin script (Cyrillic, Greek, CJK, ...).
// English is the only development language of this repository; see "Language" in AGENTS.md.
//
// Usage:
//   node scripts/check-language.mjs                   tracked file paths and file contents
//   node scripts/check-language.mjs --messages <range> commit messages in a git range, plus the
//                                                      PR_TITLE and PR_BODY environment variables
//
// File contents may contain non-Latin letters only on the lines allowed by `.language-allowlist`.
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, readlinkSync } from "node:fs";
import { extname } from "node:path";

const NON_LATIN_LETTER = /[^\P{L}\p{Script=Latin}]/u;
// A letter that belongs to a script other than Latin. Common letters such as U+02C6 (modifier
// circumflex) or U+2139 (information source) are not language text.
const SCRIPT_LETTER = /[^\P{L}\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u;
const UNICODE_ESCAPE = /\\u\{([0-9a-fA-F]{1,6})\}|\\u([0-9a-fA-F]{4})/g;
// Escapes are not checked in vendored third-party code checked in by Yarn, and in the allowlist,
// whose line patterns spell non-Latin text as escapes.
const ESCAPES_NOT_CHECKED = (file) =>
  file.startsWith(".yarn/releases/") || file === ".language-allowlist";
const BINARY_EXTENSIONS = new Set([
  ".eot",
  ".gif",
  ".ico",
  ".jpeg",
  ".jpg",
  ".otf",
  ".pdf",
  ".png",
  ".ttf",
  ".webp",
  ".woff",
  ".woff2",
  ".zip",
  ".gz",
  ".tgz",
]);

const violations = [];
const args = process.argv.slice(2);
if (args[0] === "--messages") {
  checkMessages(args[1]);
} else if (args.length === 0) {
  checkFiles();
} else {
  console.error("Usage: check-language.mjs [--messages <git range>]");
  process.exit(2);
}

if (violations.length > 0) {
  console.error("Non-English text found. English is the only allowed language (see AGENTS.md):\n");
  console.error(violations.join("\n"));
  process.exit(1);
}

function checkMessages(range) {
  if (!range) {
    console.error("--messages needs a git range, for example origin/main..HEAD");
    process.exit(2);
  }
  const log = execFileSync("git", ["log", "--format=%H%x00%B%x00", range], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  }).split("\0");
  let commits = 0;
  for (let index = 0; index + 1 < log.length; index += 2) {
    const sha = log[index].trim();
    if (!sha) {
      continue;
    }
    commits++;
    checkText(`commit ${sha.slice(0, 12)}`, log[index + 1]);
  }
  for (const name of ["PR_TITLE", "PR_BODY"]) {
    checkText(name, process.env[name] ?? "");
  }
  if (violations.length === 0) {
    console.log(`Language check passed (${commits} commits, PR title and body).`);
  }
}

function checkText(label, text) {
  for (const [index, line] of text.split("\n").entries()) {
    const match = NON_LATIN_LETTER.exec(line);
    if (match) {
      violations.push(`${label}:${index + 1}: '${match[0]}' ${line.trim().slice(0, 120)}`);
    }
  }
}

function checkFiles() {
  const allowlist = readAllowlist();
  const files = execFileSync("git", ["ls-files", "-z"], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  })
    .split("\0")
    .filter(Boolean);
  const tracked = new Set(files);

  for (const file of files) {
    const nameMatch = NON_LATIN_LETTER.exec(file);
    if (nameMatch) {
      violations.push(`${file}: '${nameMatch[0]}' in the file path`);
    }
    const stat = lstatOrNull(file);
    if (stat?.isSymbolicLink()) {
      const target = readlinkSync(file);
      const targetMatch = NON_LATIN_LETTER.exec(target);
      if (targetMatch) {
        violations.push(`${file}: '${targetMatch[0]}' in the symlink target ${target}`);
      }
      continue;
    }
    if (!stat?.isFile() || BINARY_EXTENSIONS.has(extname(file).toLowerCase())) {
      continue;
    }
    const text = decode(file, readFileSync(file));
    if (text === null) {
      continue;
    }
    checkFileText(file, text, allowlist.get(file));
  }

  for (const [file, entry] of allowlist) {
    if (!tracked.has(file)) {
      violations.push(`.language-allowlist:${entry.line}: '${file}' is not a tracked file`);
    } else if (!entry.used) {
      violations.push(
        `.language-allowlist:${entry.line}: '${file}' has no line with non-Latin letters that matches ${entry.pattern}`,
      );
    }
  }

  if (violations.length === 0) {
    console.log(`Language check passed (${files.length} tracked files).`);
  }
}

function checkFileText(file, text, allowed) {
  const checkEscapes = !ESCAPES_NOT_CHECKED(file);
  for (const [index, line] of text.split("\n").entries()) {
    const match = NON_LATIN_LETTER.exec(line) ?? (checkEscapes ? escapedScriptLetter(line) : null);
    if (!match) {
      continue;
    }
    if (allowed?.pattern.test(line)) {
      allowed.used = true;
      continue;
    }
    violations.push(`${file}:${index + 1}: '${match[0]}' ${line.trim().slice(0, 120)}`);
  }
}

// A `\u` escape of a Cyrillic letter in a string literal is still Cyrillic text.
function escapedScriptLetter(line) {
  for (const match of line.matchAll(UNICODE_ESCAPE)) {
    const codePoint = Number.parseInt(match[1] ?? match[2], 16);
    if (codePoint <= 0x10ffff && SCRIPT_LETTER.test(String.fromCodePoint(codePoint))) {
      return match;
    }
  }
  return null;
}

// Text files must be UTF-8 (or UTF-16 with a byte order mark). Other encodings such as
// Windows-1251 would otherwise hide Cyrillic from the check.
function decode(file, buffer) {
  if (buffer[0] === 0xff && buffer[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(buffer);
  }
  if (buffer[0] === 0xfe && buffer[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(buffer);
  }
  if (buffer.includes(0)) {
    violations.push(
      `${file}: binary content; add its extension to BINARY_EXTENSIONS in scripts/check-language.mjs`,
    );
    return null;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    violations.push(`${file}: not valid UTF-8; text files must be UTF-8`);
    return null;
  }
}

// Each entry is `<path> <regular expression>`: non-Latin letters are allowed only on the lines of
// that file that match the expression.
function readAllowlist() {
  const entries = new Map();
  for (const [index, raw] of readFileSync(".language-allowlist", "utf8").split("\n").entries()) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    const separator = line.search(/\s/);
    if (separator === -1) {
      violations.push(
        `.language-allowlist:${index + 1}: '${line}' needs a line pattern: <path> <regular expression>`,
      );
      continue;
    }
    const file = line.slice(0, separator);
    const source = line.slice(separator).trim();
    let pattern;
    try {
      pattern = new RegExp(source, "u");
    } catch (error) {
      violations.push(`.language-allowlist:${index + 1}: invalid pattern: ${error.message}`);
      continue;
    }
    if (entries.has(file)) {
      violations.push(`.language-allowlist:${index + 1}: '${file}' is listed twice`);
      continue;
    }
    entries.set(file, { pattern, line: index + 1, used: false });
  }
  return entries;
}

function lstatOrNull(file) {
  try {
    return lstatSync(file);
  } catch {
    return null;
  }
}
