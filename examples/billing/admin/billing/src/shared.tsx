import { useEffect, useState, type ReactNode } from "react";
import {
  Alert,
  AlertTitle,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Spinner,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Text,
  useAdminGraphql,
  type TypedDocumentNodeLike,
} from "zaytra/admin";

export const money = (minor: string | number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    Number(minor) / 100,
  );
export const date = (value: string) => new Date(value).toLocaleDateString();

export type Invoice = {
  id: string;
  subscriptionId: string;
  status: string;
  amountMinor: number;
  chargedAt: string;
  through: string;
};
export type Overview = {
  profile: string | null;
  balanceMinor: string;
  paidThrough: string | null;
  plans: { id: string; price: string; monthlyMinor: number; active: boolean }[];
  invoices: Invoice[];
};

export function Read<T>({
  query,
  cursor,
  children,
}: {
  query: TypedDocumentNodeLike<T, { cursor?: string }>;
  cursor?: string;
  children: (value: T) => ReactNode;
}) {
  const graphql = useAdminGraphql();
  const [revision, refresh] = useState(0);
  const [data, set] = useState<{ value: T } | { error: true }>();
  useEffect(() => {
    let current = true;
    set(undefined);
    void graphql.query(query, cursor ? { cursor } : {}).then(
      (value) => {
        if (current) set({ value });
      },
      () => {
        if (current) set({ error: true });
      },
    );
    return () => {
      current = false;
    };
  }, [graphql, query, revision, cursor]);
  if (!data) return <Spinner aria-label="Loading billing" />;
  return (
    <Stack direction="column" gap={8}>
      {"error" in data ? (
        <Alert variant="warning">
          <AlertTitle>Billing is temporarily unavailable.</AlertTitle>
        </Alert>
      ) : (
        children(data.value)
      )}
      <Button
        size="sm"
        variant="link"
        type="button"
        style={{ alignSelf: "start", paddingInline: 0 }}
        onClick={() => refresh((n) => n + 1)}
      >
        Refresh billing
      </Button>
    </Stack>
  );
}

const PAGE_SIZE = 10;

export function Invoices({ items }: { items: Invoice[] }) {
  const [page, setPage] = useState(0);
  const pages = Math.ceil(items.length / PAGE_SIZE);
  const visible = items.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  if (!items.length) {
    return <Text tone="secondary">No invoices yet</Text>;
  }
  return (
    <Stack direction="column" gap={8}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Invoice</TableHead>
            <TableHead>Charged</TableHead>
            <TableHead>Through</TableHead>
            <TableHead style={{ textAlign: "right" }}>Amount</TableHead>
            <TableHead>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {visible.map((invoice) => (
            <TableRow key={invoice.id}>
              <TableCell>{invoice.id}</TableCell>
              <TableCell>{date(invoice.chargedAt)}</TableCell>
              <TableCell>{date(invoice.through)}</TableCell>
              <TableCell style={{ textAlign: "right" }}>{money(invoice.amountMinor)}</TableCell>
              <TableCell>
                <Badge variant="outline">{invoice.status}</Badge>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {pages > 1 && (
        <Stack gap={8} justify="flex-end" align="center">
          <Button
            size="sm"
            variant="outline"
            type="button"
            disabled={page === 0}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </Button>
          <Text tone="secondary">
            {page + 1} / {pages}
          </Text>
          <Button
            size="sm"
            variant="outline"
            type="button"
            disabled={page >= pages - 1}
            onClick={() => setPage(page + 1)}
          >
            Next
          </Button>
        </Stack>
      )}
    </Stack>
  );
}

/** A labelled figure: the module's replacement for a statistic widget. */
export function Stat({
  title,
  value,
  suffix,
}: {
  title: ReactNode;
  value: ReactNode;
  suffix?: ReactNode;
}) {
  return (
    <Stack direction="column" gap={4}>
      <Text tone="secondary">{title}</Text>
      <span style={{ fontSize: 24, lineHeight: 1.33 }}>
        {value}
        {suffix ? <span style={{ fontSize: 16, marginInlineStart: 4 }}>{suffix}</span> : null}
      </span>
    </Stack>
  );
}

export function Plans({ value }: { value: Overview }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{value.profile ?? "Awaiting profile"}</CardTitle>
      </CardHeader>
      <CardContent>
        <Stack direction="column" gap={8}>
          {value.plans.map((p) => (
            <Stack key={p.id} gap={8} align="center">
              <Badge variant={p.active ? "info" : "muted"}>
                {p.active ? "Recurring" : "Cancelled"}
              </Badge>
              {p.price} · {money(p.monthlyMinor)} / month
            </Stack>
          ))}
          {!value.plans.length && <Text tone="secondary">No subscription yet</Text>}
          {value.paidThrough && <span>Paid through {date(value.paidThrough)}</span>}
          <strong>Outstanding {money(value.balanceMinor)}</strong>
        </Stack>
      </CardContent>
    </Card>
  );
}
