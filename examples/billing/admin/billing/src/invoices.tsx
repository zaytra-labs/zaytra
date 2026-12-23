import { Workspace } from "./workspace";
import { Invoices } from "./shared";

export default function InvoiceList() {
  return <Workspace>{(value) => <Invoices items={value.invoices} />}</Workspace>;
}
