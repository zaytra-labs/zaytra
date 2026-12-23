/**
 * @e2eScope Ops profiles
 * @e2e UI-opro — Create a technical profile and compare the published terms
 * @e2e UI-opvo — Show the profiles and the limit catalog to a limited role
 */
"use client";

import Link from "next/link";
import { LuCheck, LuPencil, LuPlus } from "react-icons/lu";
import { useIntl } from "react-intl";
import { Badge, Button, EmptyState, Section, TableCell, TableRow, Text } from "zaytra/admin";
import { DataLayout } from "@/layouts/data";
import { OpsErrorState } from "../../shared/components/ops-error";
import { CellText, OpsTable } from "../../shared/components/ops-table";
import { formatAmount, formatTermValue, sameTerm } from "../../shared/format";
import { useModeLabel } from "../../shared/components/term-fields";
import { useOperatorSession } from "../../shared/session/operator-session";
import { useCreateProfileModal } from "../../modals";
import { useEntitlementProfiles, useLimitCatalog } from "../hooks";
import { draftDifferences, publishedTerms } from "../lib";

const messages = {
  title: { id: "admin.ops.profiles.title", defaultMessage: "Technical profiles" },
  description: {
    id: "admin.ops.profiles.description",
    defaultMessage:
      "A profile is a versioned set of limit terms. An organization runs on one profile version; publishing a new version does not move anyone.",
  },
  create: { id: "admin.ops.profiles.create", defaultMessage: "New profile" },
  published: { id: "admin.ops.profiles.published", defaultMessage: "Published" },
  draftChanges: { id: "admin.ops.profiles.draftChanges", defaultMessage: "Draft changes" },
  unpublished: { id: "admin.ops.profiles.unpublished", defaultMessage: "Not published" },
  summary: {
    id: "admin.ops.profiles.summary",
    defaultMessage:
      "Published version {version} · {count, plural, one {# version} other {# versions}}",
  },
  summaryDraft: {
    id: "admin.ops.profiles.summaryDraft",
    defaultMessage:
      "Published version {version} · draft differs in {count, plural, one {# term} other {# terms}}",
  },
  summaryNew: { id: "admin.ops.profiles.summaryNew", defaultMessage: "Only a draft" },
  matrix: { id: "admin.ops.profiles.matrix", defaultMessage: "Published terms" },
  matrixDescription: {
    id: "admin.ops.profiles.matrixDescription",
    defaultMessage:
      "Each cell shows the published value and its mode. Draft changes are marked until they are published.",
  },
  limit: { id: "admin.ops.profiles.limit", defaultMessage: "Limit" },
  scope: { id: "admin.ops.profiles.scope", defaultMessage: "Scope" },
  ceiling: { id: "admin.ops.profiles.ceiling", defaultMessage: "Ceiling" },
  draft: { id: "admin.ops.profiles.draft", defaultMessage: "Draft: {value}" },
  catalog: { id: "admin.ops.profiles.catalog", defaultMessage: "Limit catalog" },
  catalogDescription: {
    id: "admin.ops.profiles.catalogDescription",
    defaultMessage: "Declared by services and read-only here. Changes ship with a release.",
  },
  key: { id: "admin.ops.profiles.key", defaultMessage: "Key" },
  kind: { id: "admin.ops.profiles.kind", defaultMessage: "Kind" },
  unit: { id: "admin.ops.profiles.unit", defaultMessage: "Unit" },
  modes: { id: "admin.ops.profiles.modes", defaultMessage: "Modes" },
  range: { id: "admin.ops.profiles.range", defaultMessage: "Range" },
  countedAs: { id: "admin.ops.profiles.countedAs", defaultMessage: "Counted as" },
  available: { id: "admin.ops.profiles.available", defaultMessage: "Available" },
  no: { id: "admin.ops.profiles.no", defaultMessage: "No" },
  editDraft: { id: "admin.ops.profiles.editDraft", defaultMessage: "Edit draft" },
  open: { id: "admin.ops.profiles.open", defaultMessage: "Open" },
  any: { id: "admin.ops.profiles.any", defaultMessage: "any" },
  empty: { id: "admin.ops.profiles.empty", defaultMessage: "There are no profiles yet." },
};

export default function ProfilesPage() {
  const intl = useIntl();
  const modeLabel = useModeLabel();
  const { can } = useOperatorSession();
  const { profiles, loading, error, refetch } = useEntitlementProfiles();
  const { tenantLimits: catalog } = useLimitCatalog({ skip: !can("resources:read") });
  const { push: openCreate } = useCreateProfileModal();
  return (
    <DataLayout
      name="ops-profiles"
      title={intl.formatMessage(messages.title)}
      description={intl.formatMessage(messages.description)}
      loading={loading}
      fullWidth
      extra={
        can("profiles:write") && (
          <Button type="button" variant="outline" onClick={() => openCreate({})}>
            <LuPlus aria-hidden />
            {intl.formatMessage(messages.create)}
          </Button>
        )
      }
    >
      {error ? (
        <OpsErrorState error={error} onRetry={() => void refetch()} />
      ) : !profiles.length ? (
        !loading && <EmptyState title={intl.formatMessage(messages.empty)} />
      ) : (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {profiles.map((profile) => {
              const changed = draftDifferences(profile).length;
              const status =
                profile.published === 0
                  ? { label: messages.unpublished, variant: "muted" as const }
                  : changed
                    ? { label: messages.draftChanges, variant: "warning" as const }
                    : { label: messages.published, variant: "success" as const };
              return (
                <div
                  key={profile.code}
                  className="flex items-start justify-between gap-3 rounded-xl border border-border bg-card p-4 shadow-xs"
                >
                  <div className="flex min-w-0 flex-col gap-2">
                    <div className="flex items-center gap-2">
                      <Text code truncate>
                        {profile.code}
                      </Text>
                      <Badge variant={status.variant}>{intl.formatMessage(status.label)}</Badge>
                    </div>
                    <span className="text-sm text-muted-foreground">
                      {profile.published === 0
                        ? intl.formatMessage(messages.summaryNew)
                        : changed
                          ? intl.formatMessage(messages.summaryDraft, {
                              version: profile.published,
                              count: changed,
                            })
                          : intl.formatMessage(messages.summary, {
                              version: profile.published,
                              count: profile.versions.length,
                            })}
                    </span>
                  </div>
                  <Button asChild variant="outline" size="sm">
                    <Link href={"/profiles/" + encodeURIComponent(profile.code)}>
                      {can("profiles:write") && <LuPencil aria-hidden />}
                      {intl.formatMessage(
                        can("profiles:write") ? messages.editDraft : messages.open,
                      )}
                    </Link>
                  </Button>
                </div>
              );
            })}
          </div>
          {catalog.length > 0 && (
            <Section
              variant="plain"
              title={intl.formatMessage(messages.matrix)}
              description={intl.formatMessage(messages.matrixDescription)}
              flush
            >
              <OpsTable
                columns={[
                  { key: "limit", label: intl.formatMessage(messages.limit) },
                  { key: "scope", label: intl.formatMessage(messages.scope) },
                  ...profiles.map((profile) => ({
                    key: "profile:" + profile.code,
                    label: <Text code>{profile.code}</Text>,
                  })),
                  { key: "ceiling", label: intl.formatMessage(messages.ceiling) },
                ]}
              >
                {catalog.map((limit) => (
                  <TableRow key={limit.key}>
                    <TableCell>
                      <CellText mono title={limit.key} />
                    </TableCell>
                    <TableCell className="capitalize">{limit.scope}</TableCell>
                    {profiles.map((profile) => {
                      const published = publishedTerms(profile).find(
                        (term) => term.key === limit.key,
                      );
                      const draft = profile.draft.find((term) => term.key === limit.key);
                      const changed = !sameTerm(published, draft);
                      return (
                        <TableCell key={profile.code}>
                          <div className="flex items-center gap-3">
                            <CellText
                              title={formatTermValue(published)}
                              sub={published?.mode ? modeLabel(published.mode) : undefined}
                            />
                            {changed && (
                              <Badge variant="outline">
                                {intl.formatMessage(messages.draft, {
                                  value: formatTermValue(draft),
                                })}
                              </Badge>
                            )}
                          </div>
                        </TableCell>
                      );
                    })}
                    <TableCell>
                      {limit.ceiling === null || limit.ceiling === undefined
                        ? "—"
                        : formatAmount(limit.ceiling, limit.unit)}
                    </TableCell>
                  </TableRow>
                ))}
              </OpsTable>
            </Section>
          )}
          {catalog.length > 0 && (
            <Section
              variant="plain"
              title={intl.formatMessage(messages.catalog)}
              description={intl.formatMessage(messages.catalogDescription)}
              flush
            >
              <OpsTable
                columns={[
                  { key: "key", label: intl.formatMessage(messages.key) },
                  { key: "kind", label: intl.formatMessage(messages.kind) },
                  { key: "unit", label: intl.formatMessage(messages.unit) },
                  { key: "modes", label: intl.formatMessage(messages.modes) },
                  { key: "range", label: intl.formatMessage(messages.range) },
                  { key: "countedAs", label: intl.formatMessage(messages.countedAs) },
                  { key: "available", label: intl.formatMessage(messages.available) },
                ]}
              >
                {catalog.map((limit) => (
                  <TableRow key={limit.key}>
                    <TableCell>
                      <CellText mono title={limit.key} />
                    </TableCell>
                    <TableCell className="capitalize">{limit.kind.toLowerCase()}</TableCell>
                    <TableCell>{limit.unit ?? "—"}</TableCell>
                    <TableCell>
                      {limit.modes
                        .map((mode) => mode.charAt(0) + mode.slice(1).toLowerCase())
                        .join(", ") || "—"}
                    </TableCell>
                    <TableCell>
                      {formatAmount(limit.min ?? 0, limit.unit)} –{" "}
                      {limit.max === null || limit.max === undefined
                        ? intl.formatMessage(messages.any)
                        : formatAmount(limit.max, limit.unit)}
                    </TableCell>
                    <TableCell className="whitespace-normal">{limit.countedAs ?? "—"}</TableCell>
                    <TableCell>
                      {limit.available ? (
                        <LuCheck
                          className="size-4 text-success"
                          role="img"
                          aria-label={intl.formatMessage(messages.available)}
                        />
                      ) : (
                        intl.formatMessage(messages.no)
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </OpsTable>
            </Section>
          )}
        </div>
      )}
    </DataLayout>
  );
}
