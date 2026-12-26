import { ConfirmError, useAdminGraphql, useAdminNotifications, useConfirm } from "zaytra/admin";
import {
  ChangeBillingPlanDocument,
  KeepBillingPlanDocument,
  type ChangeBillingPlanMutation,
  type ChangeBillingPlanMutationVariables,
  type KeepBillingPlanMutation,
  type KeepBillingPlanMutationVariables,
} from "./graphql/generated";
import {
  changeableSubscription,
  direction,
  planOf,
  refusal,
  type Account,
  type Plan,
} from "./model";

const date = (value: string | null | undefined) =>
  value ? new Date(value).toLocaleDateString() : "the end of the billing period";

/** Changes of the current subscription. Each dialog keeps one request, so a retry is safe. */
export function usePlanChange(account: Account | null | undefined, changed: () => void) {
  const api = useAdminGraphql();
  const confirm = useConfirm();
  const notice = useAdminNotifications();
  const sub = account ? changeableSubscription(account.subscriptions) : undefined;
  const current = account && sub ? planOf(account, sub) : undefined;

  async function request<T>(action: () => Promise<T>) {
    try {
      return await action();
    } catch (error) {
      const refused = refusal(error);
      if (refused) {
        changed();
        throw new ConfirmError(refused.text);
      }
      throw error;
    }
  }

  async function submit(target: Plan | null, requestId: string) {
    const { billingPlanChange: result } = await request(() =>
      api.mutate<ChangeBillingPlanMutation, ChangeBillingPlanMutationVariables>(
        ChangeBillingPlanDocument,
        { price: target?.price, requestId },
      ),
    );
    if (result.status === "FAILED") {
      throw new ConfirmError("The payment was declined. Update the payment method and try again.");
    }
    if (target && result.status === "APPLIED") {
      notice.success("The plan is now " + target.label);
    }
    if (target && result.status === "PENDING") {
      notice.info(target.label + " starts once its invoice is paid");
    }
    changed();
  }

  function change(target: Plan) {
    if (!current || !sub) {
      return;
    }
    const requestId = crypto.randomUUID();
    const upgrade = direction(current, target) === "upgrade";
    void confirm({
      title: (upgrade ? "Upgrade to " : "Switch to ") + target.label + "?",
      content: upgrade
        ? "The difference for the rest of the billing period is charged to the saved payment method. " +
          target.label +
          " starts once it is paid."
        : current.label +
          " stays until " +
          date(sub.endsAt) +
          ". Then " +
          target.label +
          " starts.",
      okText: upgrade ? "Upgrade and pay" : "Switch plan",
      onConfirm: () => submit(target, requestId),
    });
  }

  function cancel() {
    if (!current || !sub) {
      return;
    }
    const requestId = crypto.randomUUID();
    void confirm({
      kind: "destructive",
      title: "Cancel " + current.label + "?",
      content:
        current.label +
        " stays until " +
        date(sub.endsAt) +
        ". Then the organization moves to the free plan. You can undo this until that date.",
      okText: "Cancel subscription",
      cancelText: "Keep subscription",
      onConfirm: () => submit(null, requestId),
    });
  }

  function keep() {
    if (!current) {
      return;
    }
    const requestId = crypto.randomUUID();
    void confirm({
      title: "Keep " + current.label + "?",
      content: "The scheduled change is removed and " + current.label + " renews as before.",
      okText: "Keep " + current.label,
      onConfirm: async () => {
        await request(() =>
          api.mutate<KeepBillingPlanMutation, KeepBillingPlanMutationVariables>(
            KeepBillingPlanDocument,
            { requestId },
          ),
        );
        changed();
      },
    });
  }

  return { change, cancel, keep };
}
