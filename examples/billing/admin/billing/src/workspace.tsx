import { gql } from "@apollo/client";
import { useOrganizationContext } from "zaytra/admin";
import type { ReactNode } from "react";
import { Read, type Overview } from "./shared";

export type Tenant = Overview & { canManage: boolean };
const query = gql`
  query MyBillingView {
    myBilling {
      profile
      balanceMinor
      paidThrough
      canManage
      plans {
        id
        price
        monthlyMinor
        active
      }
      invoices {
        id
        subscriptionId
        chargedAt
        through
        amountMinor
        status
      }
    }
  }
`;

export function Workspace({ children }: { children: (value: Tenant) => ReactNode }) {
  const { organizationId } = useOrganizationContext();
  return (
    <Read<{ myBilling: Tenant | null }> key={organizationId} query={query}>
      {({ myBilling }) =>
        myBilling ? children(myBilling) : "This account is awaiting billing setup."
      }
    </Read>
  );
}
