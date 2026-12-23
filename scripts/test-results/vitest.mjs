import { writeResults } from "./report.mjs";

export default class VitestResults {
  onTestRunEnd(modules) {
    writeResults(
      modules.map((module) => ({
        file: module.moduleId,
        failed: module.state() === "failed",
        tests: [...module.children.allTests()].map((test) => ({
          title: test.fullName,
          status: test.result().state,
        })),
      })),
    );
  }
}
