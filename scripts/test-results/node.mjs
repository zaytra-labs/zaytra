import { writeResults } from "./report.mjs";

/** Reporter of `node --test`. Events of nested tests follow the declaration order of their file. */
export default async function* nodeResults(source) {
  const files = new Map();
  const entry = (file) => {
    if (!files.has(file)) {
      files.set(file, { file, failed: false, tests: [], names: [] });
    }
    return files.get(file);
  };
  for await (const { type, data } of source) {
    if (!data?.file) {
      continue;
    }
    if (type === "test:start") {
      const { names } = entry(data.file);
      names.length = data.nesting;
      names[data.nesting] = data.name;
    } else if (type === "test:pass" || type === "test:fail") {
      const file = entry(data.file);
      const passed = type === "test:pass";
      file.failed ||= !passed;
      // A file that did not load fails as a test named after itself.
      if (!passed && data.nesting === 0 && data.file.endsWith(data.name)) {
        continue;
      }
      const skipped = data.skip !== undefined || data.todo !== undefined;
      // A passed group says nothing about its tests; a failed one may have failed in a hook.
      if (passed && data.details?.type === "suite") {
        continue;
      }
      file.tests.push({
        title: [...file.names.slice(0, data.nesting), data.name].join(" "),
        status: skipped ? "skipped" : passed ? "passed" : "failed",
      });
    }
  }
  writeResults([...files.values()]);
}
