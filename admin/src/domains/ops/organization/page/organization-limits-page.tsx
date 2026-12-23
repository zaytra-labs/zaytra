/**
 * @e2eScope Ops limits
 * @e2e UI-olim — Override a limit, schedule a profile change and retry the delivery
 * @e2e UI-oled — Check an override and discard it before it is applied
 * @e2e UI-olsc — Refuse a change over a scheduled one until it is replaced
 * @e2e UI-olmv — Move an organization to a newly published version
 * @e2e UI-olro — Show the limits to a limited role without the changes
 */
"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useIntl } from "react-intl";
import { LuRefreshCw } from "react-icons/lu";
import {
  Badge,
  Button,
  EmptyState,
  Progress,
  RecordFields,
  Section,
  SelectField,
  TableCell,
  TableRow,
  Text,
  useToast,
} from "zaytra/admin";
import type {
  OpsOperationsLimit,
  OpsOperationsOverrideInput,
  OpsOperationsDelivery,
  OpsOperationsTerm,
} from "@/graphql/ops-types";
import { DataLayout } from "@/layouts/data";
import { useBreadcrumbs } from "@/layouts/shell";
import type { ModulePageProps } from "@/registry";
import { useEntitlementProfiles } from "../../profiles/hooks";
import { OpsErrorState, useOpsErrorText } from "../../shared/components/ops-error";
import { CellText, OpsTable } from "../../shared/components/ops-table";
import { useModeLabel } from "../../shared/components/term-fields";
import {
  formatAge,
  formatAmount,
  formatDate,
  formatDateTime,
  formatTermValue,
  sameTerm,
} from "../../shared/format";
import { routeParam } from "../../shared/route-param";
import { useOperatorSession } from "../../shared/session/operator-session";
import { termInput, termProblem } from "../../shared/terms";
import {
  EntitlementChangeForm,
  OrganizationHeader,
  OverrideEditor,
  type EntitlementChange,
  type OverrideDraft,
} from "../components";
import {
  useApplyEntitlements,
  useOrganization,
  useOrganizationEntitlements,
  useRetryDelivery,
} from "../hooks";

const messages = {
  breadcrumb: { id: "admin.ops.limits.breadcrumb", defaultMessage: "Limits and usage" },
  notFound: { id: "admin.ops.organization.notFound", defaultMessage: "Organization not found." },
  assignment: { id: "admin.ops.limits.assignment", defaultMessage: "Assignment" },
  assignmentDescription: {
    id: "admin.ops.limits.assignmentDescription",
    defaultMessage:
      "The profile version this organization runs on. Publishing a new version does not move it.",
  },
  profile: { id: "admin.ops.limits.profile", defaultMessage: "Profile" },
  version: { id: "admin.ops.limits.version", defaultMessage: "Version" },
  state: { id: "admin.ops.limits.state", defaultMessage: "State" },
  active: { id: "admin.ops.limits.active", defaultMessage: "Active" },
  activating: { id: "admin.ops.limits.activating", defaultMessage: "Activating" },
  activationError: { id: "admin.ops.limits.activationError", defaultMessage: "Activation error" },
  none: { id: "admin.ops.limits.none", defaultMessage: "None" },
  unassigned: { id: "admin.ops.limits.unassigned", defaultMessage: "No profile is assigned." },
  changeTo: { id: "admin.ops.limits.changeTo", defaultMessage: "Change to" },
  profileOption: { id: "admin.ops.limits.profileOption", defaultMessage: "{code} · v{version}" },
  currentProfile: {
    id: "admin.ops.limits.currentProfile",
    defaultMessage: "{code} · v{version} (current)",
  },
  moveToLatest: {
    id: "admin.ops.limits.moveToLatest",
    defaultMessage: "Move to the published v{version}",
  },
  limits: { id: "admin.ops.limits.limits", defaultMessage: "Limits" },
  limitsDescription: {
    id: "admin.ops.limits.limitsDescription",
    defaultMessage:
      "An override replaces one value for this organization. Values cannot exceed the ceiling. Project overrides are kept as they are.",
  },
  limit: { id: "admin.ops.limits.limit", defaultMessage: "Limit" },
  scope: { id: "admin.ops.limits.scope", defaultMessage: "Scope" },
  profileValue: { id: "admin.ops.limits.profileValue", defaultMessage: "Profile value" },
  override: { id: "admin.ops.limits.override", defaultMessage: "Override" },
  usage: { id: "admin.ops.limits.usage", defaultMessage: "Usage" },
  followProfile: { id: "admin.ops.limits.followProfile", defaultMessage: "Follow profile" },
  until: { id: "admin.ops.limits.until", defaultMessage: "until {date}" },
  of: { id: "admin.ops.limits.of", defaultMessage: "{used} of {limit}" },
  observed: { id: "admin.ops.limits.observed", defaultMessage: "Observed {age} ago" },
  unbounded: { id: "admin.ops.limits.unbounded", defaultMessage: "No limit to compare" },
  perRequest: { id: "admin.ops.limits.perRequest", defaultMessage: "Checked on each request" },
  ceiling: { id: "admin.ops.limits.ceiling", defaultMessage: "ceiling {value}" },
  change: { id: "admin.ops.limits.change", defaultMessage: "{before} → {after}" },
  scheduled: { id: "admin.ops.limits.scheduled", defaultMessage: "Scheduled changes" },
  scheduledDescription: {
    id: "admin.ops.limits.scheduledDescription",
    defaultMessage: "Changes that take effect later. A conflicting change needs Replace pending.",
  },
  effectiveAt: { id: "admin.ops.limits.effectiveAt", defaultMessage: "Effective at" },
  overrides: { id: "admin.ops.limits.overrides", defaultMessage: "Overrides" },
  noScheduled: { id: "admin.ops.limits.noScheduled", defaultMessage: "Nothing is scheduled." },
  delivery: { id: "admin.ops.limits.delivery", defaultMessage: "Delivery to services" },
  deliveryDescription: {
    id: "admin.ops.limits.deliveryDescription",
    defaultMessage:
      "Each service installs the limits and confirms them. Usage values come from the same report.",
  },
  retry: { id: "admin.ops.limits.retry", defaultMessage: "Retry delivery" },
  retried: { id: "admin.ops.limits.retried", defaultMessage: "Delivery retried" },
  service: { id: "admin.ops.limits.service", defaultMessage: "Service" },
  desired: { id: "admin.ops.limits.desired", defaultMessage: "Desired revision" },
  installed: { id: "admin.ops.limits.installed", defaultMessage: "Installed" },
  lag: { id: "admin.ops.limits.lag", defaultMessage: "Lag" },
  confirmed: { id: "admin.ops.limits.confirmed", defaultMessage: "Confirmed" },
  status: { id: "admin.ops.limits.status", defaultMessage: "Status" },
  statusConfirmed: { id: "admin.ops.limits.statusConfirmed", defaultMessage: "Confirmed" },
  statusWaiting: {
    id: "admin.ops.limits.statusWaiting",
    defaultMessage: "Waiting for confirmation",
  },
  statusFailed: { id: "admin.ops.limits.statusFailed", defaultMessage: "Failed: {error}" },
};

type Limit = Pick<
  OpsOperationsLimit,
  "key" | "kind" | "unit" | "modes" | "scope" | "ceiling" | "countedAs" | "defaultTerm"
>;
type Term = Pick<OpsOperationsTerm, "kind" | "unit" | "mode" | "value" | "enabled">;

function deliveryVariant(service: Pick<OpsOperationsDelivery, "error" | "lag" | "confirmedAt">) {
  if (service.error) {
    return "error" as const;
  }
  return service.lag > 0 || !service.confirmedAt ? ("warning" as const) : ("success" as const);
}

/** Assignment, overrides, scheduled switches and delivery of the limits of one organization. */
export default function OrganizationLimitsPage({ pathParams }: ModulePageProps) {
  const organizationId = routeParam(pathParams.organizationId);
  // Drafts belong to one organization: another organization starts with a clean page.
  return <OrganizationLimits key={organizationId} organizationId={organizationId} />;
}

function OrganizationLimits({ organizationId }: { organizationId: string }) {
  const intl = useIntl();
  const router = useRouter();
  const toast = useToast();
  const errorText = useOpsErrorText();
  const { can } = useOperatorSession();
  const organization = useOrganization(organizationId);
  const entitlements = useOrganizationEntitlements(organizationId);
  const profileList = useEntitlementProfiles();
  const { profiles, published } = profileList;
  const { retryDelivery, loading: retrying } = useRetryDelivery();
  const { applyEntitlements } = useApplyEntitlements();
  const modeLabel = useModeLabel();
  const [drafts, setDrafts] = useState<Record<string, OverrideDraft | null>>({});
  const [profileCode, setProfileCode] = useState<string>();
  const state = entitlements.state;
  const assignment = state?.profile ?? null;
  const assignedTerms = useMemo(() => {
    const profile = profiles.find((item) => item.code === assignment?.code);
    const version = profile?.versions.find((item) => item.version === assignment?.version);
    return new Map((version?.terms ?? []).map((term) => [term.key, term]));
  }, [assignment, profiles]);
  const organizationPath = "/organizations/" + encodeURIComponent(organizationId);
  const back = () => router.push(organizationPath);
  useBreadcrumbs([
    { label: organization.name, href: organizationPath },
    { label: intl.formatMessage(messages.breadcrumb) },
  ]);

  const error = organization.error ?? entitlements.error ?? profileList.error;
  if (error || !organization.organization || !state) {
    const loading = organization.loading || entitlements.loading;
    return (
      <DataLayout name="ops-organization-limits" loading={loading} onBack={back}>
        {error ? (
          <OpsErrorState
            error={error}
            onRetry={() => {
              void organization.refetch();
              void entitlements.refetch();
              void profileList.refetch();
            }}
          />
        ) : (
          !loading && <EmptyState heading title={intl.formatMessage(messages.notFound)} />
        )}
      </DataLayout>
    );
  }

  const name = organization.name;
  // Overrides belong to an assignment: without one there is nothing to apply them to.
  const editable = can("overrides:write") && !!assignment;
  const catalog = state.catalog.filter((limit) => limit.scope !== "instance");
  /** The stored override of one limit for the whole organization. */
  const storedOverride = (key: string): OverrideDraft | null => {
    const stored = assignment?.overrides.find((item) => !item.projectId && item.term.key === key);
    return stored ? { ...stored.term, expiresAt: stored.expiresAt } : null;
  };
  const overrideOf = (key: string) => (key in drafts ? drafts[key] : storedOverride(key));
  const edit = (key: string, override: OverrideDraft | null) => {
    const { [key]: _previous, ...rest } = drafts;
    const stored = storedOverride(key);
    const unchanged =
      sameTerm(stored, override) && (stored?.expiresAt ?? null) === (override?.expiresAt ?? null);
    setDrafts(unchanged ? rest : { ...rest, [key]: override });
  };
  const changed = catalog.filter((limit) => limit.key in drafts);
  const latestVersion = (code: string) => published.find((item) => item.code === code)?.published;
  // Choosing the assigned code again moves the organization to its latest published version.
  const profileChanged =
    !!profileCode &&
    (profileCode !== assignment?.code || latestVersion(profileCode) !== assignment?.version);
  const invalid = changed.some((limit) => {
    const draft = drafts[limit.key];
    return !!draft && !!termProblem(limit, draft);
  });
  const profileTerm = (limit: Limit) => assignedTerms.get(limit.key) ?? limit.defaultTerm;

  const usage = (limit: Limit, applied: Term | null | undefined) => {
    const observation = state.services
      .flatMap((service) => service.observations)
      .find((item) => item.key === limit.key && !item.projectId);
    if (observation?.value === null || observation?.value === undefined) {
      return (
        <CellText
          title="—"
          sub={limit.kind === "MAX" ? intl.formatMessage(messages.perRequest) : undefined}
        />
      );
    }
    const used = formatAmount(observation.value, limit.unit);
    const observed =
      observation.stale && observation.observedAt
        ? intl.formatMessage(messages.observed, {
            age: formatAge(observation.observedAt, Date.now()),
          })
        : undefined;
    if (applied?.mode !== "HARD" || applied.value === null || applied.value === undefined) {
      return <CellText title={used} sub={observed ?? intl.formatMessage(messages.unbounded)} />;
    }
    const full = observation.value >= applied.value;
    return (
      <div className="flex flex-col gap-1">
        <span>
          {intl.formatMessage(messages.of, {
            used,
            limit: formatAmount(applied.value, limit.unit),
          })}
        </span>
        <Progress
          className="h-1.5 bg-muted"
          indicatorClassName={full ? "bg-destructive" : undefined}
          aria-label={limit.key}
          value={full ? 100 : (observation.value / applied.value) * 100}
        />
        {observed && <span className="text-xs text-muted-foreground">{observed}</span>}
      </div>
    );
  };

  const overrideText = (limit: Limit, override: OverrideDraft | null) =>
    override
      ? formatTermValue({ kind: limit.kind, unit: limit.unit, ...override }) +
        (override.expiresAt
          ? " " + intl.formatMessage(messages.until, { date: formatDate(override.expiresAt) })
          : "")
      : intl.formatMessage(messages.followProfile);

  /** Project overrides and untouched organization overrides are sent back as they are. */
  const overrides = (): OpsOperationsOverrideInput[] => [
    ...(assignment?.overrides ?? [])
      .filter((item) => item.projectId || !(item.term.key in drafts))
      .map((item) => ({
        term: termInput(item.term, item.term),
        projectId: item.projectId,
        expiresAt: item.expiresAt,
      })),
    ...changed.flatMap((limit) => {
      const draft = drafts[limit.key];
      return draft ? [{ term: termInput(limit, draft), expiresAt: draft.expiresAt }] : [];
    }),
  ];

  const apply = (change: EntitlementChange) =>
    applyEntitlements({
      organizationId,
      profileCode: profileCode ?? assignment!.code,
      overrides: overrides(),
      ...change,
    });

  const discard = () => {
    setDrafts({});
    setProfileCode(undefined);
  };

  const retry = () =>
    retryDelivery().then(
      () => toast.success(intl.formatMessage(messages.retried)),
      (failure: unknown) => toast.error(errorText(failure)),
    );

  return (
    <DataLayout name="ops-organization-limits" fullWidth>
      <div className="flex flex-col gap-6">
        <OrganizationHeader organization={organization.organization} name={name} />
        <Section
          variant="plain"
          title={intl.formatMessage(messages.assignment)}
          description={intl.formatMessage(messages.assignmentDescription)}
        >
          {assignment ? (
            <div className="flex flex-col gap-4">
              <RecordFields
                items={[
                  {
                    label: intl.formatMessage(messages.profile),
                    value: <Text code>{assignment.code}</Text>,
                  },
                  { label: intl.formatMessage(messages.version), value: assignment.version },
                  {
                    label: intl.formatMessage(messages.state),
                    value: (
                      <Badge variant={assignment.active ? "success" : "warning"}>
                        {intl.formatMessage(
                          assignment.active ? messages.active : messages.activating,
                        )}
                      </Badge>
                    ),
                  },
                  {
                    label: intl.formatMessage(messages.activationError),
                    value: assignment.activationError ?? intl.formatMessage(messages.none),
                  },
                ]}
              />
              {editable && (
                <div className="flex max-w-90 flex-col gap-1.5">
                  <label className="text-sm font-medium" htmlFor="ops-assign-profile">
                    {intl.formatMessage(messages.changeTo)}
                  </label>
                  <SelectField
                    id="ops-assign-profile"
                    value={profileCode ?? assignment.code}
                    onChange={setProfileCode}
                    options={published.map((item) => ({
                      value: item.code,
                      label: intl.formatMessage(
                        item.code === assignment.code && item.published === assignment.version
                          ? messages.currentProfile
                          : messages.profileOption,
                        { code: item.code, version: item.published },
                      ),
                    }))}
                  />
                  {!profileChanged &&
                    (latestVersion(assignment.code) ?? 0) > assignment.version && (
                      <Button
                        type="button"
                        variant="link"
                        size="xs"
                        className="self-start px-0"
                        onClick={() => setProfileCode(assignment.code)}
                      >
                        {intl.formatMessage(messages.moveToLatest, {
                          version: latestVersion(assignment.code),
                        })}
                      </Button>
                    )}
                </div>
              )}
            </div>
          ) : (
            <p className="m-0 text-sm text-muted-foreground">
              {intl.formatMessage(messages.unassigned)}
            </p>
          )}
        </Section>
        <Section
          variant="plain"
          title={intl.formatMessage(messages.limits)}
          description={intl.formatMessage(messages.limitsDescription)}
          flush
        >
          <OpsTable
            columns={[
              { key: "limit", label: intl.formatMessage(messages.limit), className: "w-[26%]" },
              { key: "scope", label: intl.formatMessage(messages.scope) },
              { key: "profile", label: intl.formatMessage(messages.profileValue) },
              {
                key: "override",
                label: intl.formatMessage(messages.override),
                className: "w-[22%]",
              },
              { key: "usage", label: intl.formatMessage(messages.usage), className: "w-[22%]" },
            ]}
          >
            {catalog.map((limit) => {
              const inherited = profileTerm(limit);
              const override = overrideOf(limit.key);
              const enforcement = [
                inherited?.mode && modeLabel(inherited.mode),
                typeof limit.ceiling === "number" &&
                  intl.formatMessage(messages.ceiling, {
                    value: formatAmount(limit.ceiling, limit.unit),
                  }),
              ].filter(Boolean);
              return (
                <TableRow key={limit.key}>
                  <TableCell>
                    <CellText mono title={limit.key} sub={limit.countedAs} />
                  </TableCell>
                  <TableCell className="capitalize">{limit.scope}</TableCell>
                  <TableCell>
                    <CellText title={formatTermValue(inherited)} sub={enforcement.join(" · ")} />
                  </TableCell>
                  <TableCell>
                    {editable ? (
                      <OverrideEditor
                        limit={limit}
                        override={override}
                        onChange={(next) => edit(limit.key, next)}
                      />
                    ) : (
                      overrideText(limit, override)
                    )}
                  </TableCell>
                  <TableCell>
                    {usage(
                      limit,
                      override ? { kind: limit.kind, unit: limit.unit, ...override } : inherited,
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </OpsTable>
        </Section>
        {assignment && (profileChanged || changed.length > 0) && (
          <EntitlementChangeForm
            name={name}
            disabled={invalid}
            summary={{
              profile: intl.formatMessage(messages.profileOption, {
                code: profileCode ?? assignment.code,
                version: profileCode ? latestVersion(profileCode) : assignment.version,
              }),
              overrides: changed.map((limit) => {
                const stored = storedOverride(limit.key);
                return {
                  label: <span className="font-mono text-xs">{limit.key}</span>,
                  value: intl.formatMessage(messages.change, {
                    before: stored
                      ? overrideText(limit, stored)
                      : formatTermValue(profileTerm(limit)),
                    after: overrideText(limit, drafts[limit.key]),
                  }),
                };
              }),
            }}
            onApply={apply}
            onDone={discard}
          />
        )}
        <Section
          variant="plain"
          title={intl.formatMessage(messages.scheduled)}
          description={intl.formatMessage(messages.scheduledDescription)}
          flush
        >
          <OpsTable
            columns={[
              { key: "at", label: intl.formatMessage(messages.effectiveAt) },
              { key: "profile", label: intl.formatMessage(messages.profile) },
              { key: "overrides", label: intl.formatMessage(messages.overrides) },
            ]}
            empty={
              assignment?.scheduled.length ? undefined : intl.formatMessage(messages.noScheduled)
            }
          >
            {(assignment?.scheduled ?? []).map((item) => (
              <TableRow key={item.effectiveAt}>
                <TableCell>{formatDateTime(item.effectiveAt)}</TableCell>
                <TableCell>
                  {item.profileCode ? (
                    <Text code>{item.profileCode + " · v" + item.version}</Text>
                  ) : (
                    "—"
                  )}
                </TableCell>
                <TableCell className="whitespace-normal">
                  {item.overrides
                    .map((override) => override.term.key + " " + formatTermValue(override.term))
                    .join(", ") || "—"}
                </TableCell>
              </TableRow>
            ))}
          </OpsTable>
        </Section>
        <Section
          variant="plain"
          title={intl.formatMessage(messages.delivery)}
          description={intl.formatMessage(messages.deliveryDescription)}
          flush
          actions={
            can("snapshots:retry") && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                loading={retrying}
                onClick={() => void retry()}
              >
                {retrying ? null : <LuRefreshCw aria-hidden />}
                {intl.formatMessage(messages.retry)}
              </Button>
            )
          }
        >
          <OpsTable
            columns={[
              { key: "service", label: intl.formatMessage(messages.service) },
              { key: "desired", label: intl.formatMessage(messages.desired), align: "right" },
              { key: "installed", label: intl.formatMessage(messages.installed), align: "right" },
              { key: "lag", label: intl.formatMessage(messages.lag), align: "right" },
              { key: "confirmed", label: intl.formatMessage(messages.confirmed) },
              { key: "status", label: intl.formatMessage(messages.status) },
            ]}
          >
            {state.services.map((service) => {
              const variant = deliveryVariant(service);
              return (
                <TableRow key={service.desired.service}>
                  <TableCell>
                    <CellText mono title={service.desired.service} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {service.desired.revision}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {service.installed?.revision ?? "—"}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{service.lag}</TableCell>
                  <TableCell>{formatDateTime(service.confirmedAt)}</TableCell>
                  <TableCell>
                    <Badge variant={variant}>
                      {service.error
                        ? intl.formatMessage(messages.statusFailed, { error: service.error })
                        : intl.formatMessage(
                            variant === "success"
                              ? messages.statusConfirmed
                              : messages.statusWaiting,
                          )}
                    </Badge>
                  </TableCell>
                </TableRow>
              );
            })}
          </OpsTable>
        </Section>
      </div>
    </DataLayout>
  );
}
