import { ServiceActions, runtimeOf } from "zaytra/service";
import { Action, type BrokerCallContext } from "zaytra/runtime";
import { PolicyStore, type Snapshot } from "zaytra/limits";

function publisher(ctx: BrokerCallContext) {
  return (
    !ctx.app &&
    !ctx.adminContext &&
    !ctx.eventHandler &&
    ctx.caller.kind === "action" &&
    ctx.caller.service === "operations"
  );
}

export class PolicyActions extends ServiceActions {
  @Action("installPolicy", { allowCaller: publisher })
  async installPolicy(input: Snapshot, call: BrokerCallContext) {
    if (!publisher(call)) throw Error("FORBIDDEN");
    const tx = runtimeOf(this).txManager;
    return tx.run(async () => {
      const store = new PolicyStore(tx.getConnection(), this.ctx.limits);
      const installed = await store.install(input, "organization", input.target);
      return {
        installed,
        unavailableKeys: this.ctx.limits.unavailable(installed),
        observations: [],
      };
    });
  }
}
