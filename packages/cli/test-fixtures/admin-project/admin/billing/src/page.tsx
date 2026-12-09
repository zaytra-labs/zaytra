import { Card } from "antd";
import { useAdminSdk } from "zaytra/admin";
import { FormattedMessage } from "react-intl";

export default function BillingPage() {
  const sdk = useAdminSdk();
  return (
    <Card title={sdk.context.project?.name}>
      <FormattedMessage id="billing.page.title" />
    </Card>
  );
}
