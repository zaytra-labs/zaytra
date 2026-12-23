import { Card, CardContent, CardHeader, CardTitle, useAdminSdk } from "zaytra/admin";
import { FormattedMessage } from "react-intl";

export default function BillingPage() {
  const sdk = useAdminSdk();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{sdk.context.project?.name}</CardTitle>
      </CardHeader>
      <CardContent>
        <FormattedMessage id="billing.page.title" />
      </CardContent>
    </Card>
  );
}
