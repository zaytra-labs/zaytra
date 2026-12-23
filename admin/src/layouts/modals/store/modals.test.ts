import { beforeEach, describe, expect, it } from "vitest";
import { useModalStackStore } from "./modals";

const stack = () => useModalStackStore.getState();
const types = () => stack().items.map((item) => item.type);

describe("Modal stack", () => {
  beforeEach(() => stack().clear());

  it("keeps a modal that was opened while the one below it was closing", () => {
    const closing = stack().push("first");
    stack().push("second");
    stack().remove([closing]);
    expect(types()).toEqual(["second"]);
  });

  it("closes the modals above the closed one", () => {
    stack().push("first");
    const second = stack().push("second");
    stack().push("third");
    stack().pop(second);
    expect(types()).toEqual(["first"]);
    stack().pop("unknown");
    expect(types()).toEqual(["first"]);
    stack().pop();
    expect(types()).toEqual([]);
  });
});
