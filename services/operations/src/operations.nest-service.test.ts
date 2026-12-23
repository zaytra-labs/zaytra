import { expect, it, jest } from "@jest/globals";
import * as config from "@zaytra/service-config";
import { bindSurfaceTest } from "../../../scripts/test-results/surface.js";
import type { Kernel } from "./kernel/Kernel.js";

const zaytraTest = bindSurfaceTest(it);
const role = jest.fn(() => false);
jest.unstable_mockModule("@zaytra/service-config", () => ({ ...config, serviceHasRole: role }));

zaytraTest(
  {
    surface: "schedule:operations.tick",
    title: "only a scheduler starts reconciliation for the current 15-second window",
  },
  async () => {
    const { OperationsNestService } = await import("./operations.nest-service.js");
    const startWorkflow = jest.fn();
    const service = new OperationsNestService({ broker: { startWorkflow } } as unknown as Kernel);
    const clock = jest.spyOn(Date, "now").mockReturnValue(44_999);
    try {
      await service.tick();
      expect(role).toHaveBeenCalledWith("operations", "scheduler");
      expect(startWorkflow).not.toHaveBeenCalled();
      role.mockReturnValue(true);
      await service.tick();
      clock.mockReturnValue(45_000);
      await service.tick();
      for (const [call, id] of [
        [1, "2"],
        [2, "3"],
      ] as const) {
        expect(startWorkflow).toHaveBeenNthCalledWith(
          call,
          "operations.reconcileGlobal",
          {},
          { source: "content", operation: "reconcileGlobal", resourceId: id, content: { id } },
        );
      }
    } finally {
      clock.mockRestore();
    }
  },
);
