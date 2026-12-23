import { runtimeOfContext, type ServiceContext } from "zaytra/service";
import type { LedgerRepository } from "../repositories/LedgerRepository.js";
import type { MockProvider } from "../provider/MockProvider.js";

// Both subgraphs use the same read model. Explicit field selection keeps contacts, receipts,
// session tokens and lifecycle history out of the public schemas.
export function billing(ctx: ServiceContext) {
  const { repos, services, broker } = runtimeOfContext(ctx);
  const ledger: LedgerRepository = repos.ledger;
  const provider: MockProvider = services.provider;
  const instance = broker.getWorkflowRegistry().instanceId;
  async function view(org: string) {
    const [account] = await ledger.accounts(instance, org);
    if (!account?.summary) return null;
    const customer = await provider.current({ instance, org });
    const invoices = customer?.charges ?? [];
    return {
      organizationId: org,
      customerId: customer?.id,
      plans: customer?.subscriptions ?? [],
      providerStatus: customer?.state ?? "unlinked",
      profile: account.summary.profile,
      paidThrough: account.summary.paidThrough,
      balanceMinor: String(account.summary.balanceMinor),
      payoutMinor: String(account.summary.payoutMinor),
      invoices,
      review: account.summary.review,
      synchronized: account.summary.synchronized && !(await ledger.pending({ instance, org })),
    };
  }
  return { instance, broker, ledger, provider, view };
}
