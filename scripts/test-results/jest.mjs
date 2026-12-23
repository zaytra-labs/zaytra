import { writeResults } from "./report.mjs";

export default class JestResults {
  onRunComplete(_contexts, { testResults }) {
    writeResults(
      testResults.map((file) => ({
        file: file.testFilePath,
        failed: Boolean(file.testExecError) || file.numFailingTests > 0,
        tests: file.testResults.map(({ fullName, status }) => ({ title: fullName, status })),
      })),
    );
  }
}
