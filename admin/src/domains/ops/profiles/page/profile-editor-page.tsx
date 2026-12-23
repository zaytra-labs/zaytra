/**
 * @e2eScope Ops profiles
 * @e2e UI-oped — Save a draft before it can be published as a version
 * @e2e UI-opvr — Compare a draft with every published version
 * @e2e UI-opvm — Report an unknown profile and a failed load
 */
"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { LuInfo, LuSave, LuUpload } from "react-icons/lu";
import { useIntl } from "react-intl";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  EmptyState,
  Section,
  TableCell,
  TableRow,
  Text,
  useConfirm,
  useToast,
} from "zaytra/admin";
import type { OpsOperationsLimit, OpsOperationsTermInput } from "@/graphql/ops-types";
import { DataLayout } from "@/layouts/data";
import { useBreadcrumbs } from "@/layouts/shell";
import type { ModulePageProps } from "@/registry";
import { OpsErrorState, useOpsErrorText } from "../../shared/components/ops-error";
import { CellText, OpsTable } from "../../shared/components/ops-table";
import { formatAmount, formatTerm, formatTermValue, sameTerm } from "../../shared/format";
import { TermModeSelect, TermValueInput, useModeLabel } from "../../shared/components/term-fields";
import { routeParam } from "../../shared/route-param";
import { useOperatorSession } from "../../shared/session/operator-session";
import { termInput, termProblem, type TermDraft } from "../../shared/terms";
import {
  useEntitlementProfiles,
  useLimitCatalog,
  usePublishProfile,
  useSaveProfile,
} from "../hooks";

const messages = {
  title: { id: "admin.ops.profileEditor.title", defaultMessage: "draft" },
  description: {
    id: "admin.ops.profileEditor.description",
    defaultMessage:
      "Edit the draft, then publish it as v{version}. Organizations stay on the version they are assigned to.",
  },
  save: { id: "admin.ops.profileEditor.save", defaultMessage: "Save draft" },
  discard: { id: "admin.ops.profileEditor.discard", defaultMessage: "Discard" },
  saved: { id: "admin.ops.profileEditor.saved", defaultMessage: "Draft saved" },
  publish: { id: "admin.ops.profileEditor.publish", defaultMessage: "Publish v{version}" },
  published: {
    id: "admin.ops.profileEditor.published",
    defaultMessage: "Version {version} published",
  },
  publishTitle: {
    id: "admin.ops.profileEditor.publishTitle",
    defaultMessage: "Publish {code} v{version}?",
  },
  publishText: {
    id: "admin.ops.profileEditor.publishText",
    defaultMessage:
      "Publishing freezes the saved draft as v{version}. No organization moves: assign it on the Limits and usage tab of each organization.",
  },
  differs: {
    id: "admin.ops.profileEditor.differs",
    defaultMessage: "{count, plural, one {# term differs} other {# terms differ}} from v{version}",
  },
  differsText: {
    id: "admin.ops.profileEditor.differsText",
    defaultMessage: "{key} goes from {before} to {after}.",
  },
  publishHint: {
    id: "admin.ops.profileEditor.publishHint",
    defaultMessage:
      "Publishing freezes the draft as v{version}; assign it to organizations on their Limits and usage tab.",
  },
  same: { id: "admin.ops.profileEditor.same", defaultMessage: "The draft matches v{version}." },
  terms: { id: "admin.ops.profileEditor.terms", defaultMessage: "Draft terms" },
  termsDescription: {
    id: "admin.ops.profileEditor.termsDescription",
    defaultMessage: "Values are checked against each limit's range and ceiling when you save.",
  },
  limit: { id: "admin.ops.profileEditor.limit", defaultMessage: "Limit" },
  compared: { id: "admin.ops.profileEditor.compared", defaultMessage: "Published v{version}" },
  noVersion: { id: "admin.ops.profileEditor.noVersion", defaultMessage: "Published" },
  mode: { id: "admin.ops.profileEditor.mode", defaultMessage: "Mode" },
  notSet: { id: "admin.ops.profileEditor.notSet", defaultMessage: "Not set" },
  value: { id: "admin.ops.profileEditor.value", defaultMessage: "Draft value" },
  change: { id: "admin.ops.profileEditor.change", defaultMessage: "Change" },
  changed: { id: "admin.ops.profileEditor.changed", defaultMessage: "Changed" },
  describe: { id: "admin.ops.profileEditor.describe", defaultMessage: "{scope} · {kind}" },
  ceiling: {
    id: "admin.ops.profileEditor.ceiling",
    defaultMessage: "{scope} · {kind}, ceiling {value}",
  },
  versions: { id: "admin.ops.profileEditor.versions", defaultMessage: "Versions" },
  versionsDescription: {
    id: "admin.ops.profileEditor.versionsDescription",
    defaultMessage: "Published versions are frozen and cannot be edited.",
  },
  noVersions: {
    id: "admin.ops.profileEditor.noVersions",
    defaultMessage: "Nothing is published yet.",
  },
  version: { id: "admin.ops.profileEditor.version", defaultMessage: "Version" },
  state: { id: "admin.ops.profileEditor.state", defaultMessage: "State" },
  termCount: { id: "admin.ops.profileEditor.termCount", defaultMessage: "Terms" },
  latest: { id: "admin.ops.profileEditor.latest", defaultMessage: "Latest published" },
  older: { id: "admin.ops.profileEditor.older", defaultMessage: "Published" },
  compare: { id: "admin.ops.profileEditor.compare", defaultMessage: "Compare with draft" },
  comparing: { id: "admin.ops.profileEditor.comparing", defaultMessage: "Compared" },
  missing: {
    id: "admin.ops.profileEditor.missing",
    defaultMessage: "This profile does not exist.",
  },
};

type Limit = Pick<OpsOperationsLimit, "scope" | "kind" | "ceiling" | "unit">;

export default function ProfileEditorPage({ pathParams }: ModulePageProps) {
  const code = routeParam(pathParams.code);
  // Unsaved edits belong to one profile.
  return <ProfileEditor key={code} code={code} />;
}

function ProfileEditor({ code }: { code: string }) {
  const intl = useIntl();
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const errorText = useOpsErrorText();
  const { can } = useOperatorSession();
  const modeLabel = useModeLabel();
  const profiles = useEntitlementProfiles();
  const readsCatalog = can("resources:read");
  const limits = useLimitCatalog({ skip: !readsCatalog });
  const { saveProfile, loading: saving } = useSaveProfile();
  const { publishProfile } = usePublishProfile();
  /**
   * Unsaved edits. A refetch of the profile does not replace them; they end when saved or
   * discarded.
   */
  const [draft, setDraft] = useState<Map<string, OpsOperationsTermInput>>();
  const [compared, setCompared] = useState<number>();
  const profile = profiles.profiles.find((item) => item.code === code);
  const saved = useMemo(
    () => new Map((profile?.draft ?? []).map((term) => [term.key, termInput(term, term)])),
    [profile],
  );
  const current = draft ?? saved;
  const back = () => router.push("/profiles");
  useBreadcrumbs([{ label: profile?.code }]);
  const error = profiles.error ?? limits.error;

  if (error || !profile) {
    const loading = profiles.loading || limits.loading;
    return (
      <DataLayout name="ops-profile" loading={loading} onBack={back}>
        {error ? (
          <OpsErrorState
            error={error}
            onRetry={() => {
              void profiles.refetch();
              void limits.refetch();
            }}
          />
        ) : (
          !loading && <EmptyState title={intl.formatMessage(messages.missing)} />
        )}
      </DataLayout>
    );
  }

  const version = compared ?? profile.published;
  const baseline = new Map(
    (profile.versions.find((item) => item.version === version)?.terms ?? []).map((term) => [
      term.key,
      term,
    ]),
  );
  const catalog = limits.tenantLimits;
  const changedKeys = catalog
    .filter((limit) => !sameTerm(baseline.get(limit.key), current.get(limit.key)))
    .map((limit) => limit.key);
  const dirty =
    !!draft &&
    [...new Set([...saved.keys(), ...draft.keys()])].some(
      (key) => !sameTerm(saved.get(key), draft.get(key)),
    );
  const next = profile.published + 1;
  const writable = can("profiles:write") && readsCatalog;
  const invalid = catalog.some((limit) => !!termProblem(limit, current.get(limit.key)));

  /** `undefined` removes the term from the draft. */
  const change = (limit: (typeof catalog)[number], term?: TermDraft) => {
    const terms = new Map(current);
    if (term) {
      terms.set(limit.key, termInput(limit, term));
    } else {
      terms.delete(limit.key);
    }
    setDraft(terms);
  };

  const describe = (limit: Limit) => {
    const values = {
      scope: limit.scope.charAt(0).toUpperCase() + limit.scope.slice(1),
      kind: limit.kind.toLowerCase(),
    };
    return limit.ceiling === null || limit.ceiling === undefined
      ? intl.formatMessage(messages.describe, values)
      : intl.formatMessage(messages.ceiling, {
          ...values,
          value: formatAmount(limit.ceiling, limit.unit),
        });
  };

  const save = async () => {
    try {
      await saveProfile(code, [...current.values()]);
    } catch (failure) {
      toast.error(errorText(failure));
      return;
    }
    setDraft(undefined);
    toast.success(intl.formatMessage(messages.saved));
  };

  const publish = () =>
    void confirm({
      title: intl.formatMessage(messages.publishTitle, { code, version: next }),
      content: intl.formatMessage(messages.publishText, { version: next }),
      okText: intl.formatMessage(messages.publish, { version: next }),
      onConfirm: async () => {
        await publishProfile(code, next, [...saved.values()]);
        toast.success(intl.formatMessage(messages.published, { version: next }));
      },
    });

  return (
    <DataLayout
      name="ops-profile"
      title={
        <span className="flex items-center gap-2">
          <Text code className="px-2 text-sm">
            {code}
          </Text>
          {intl.formatMessage(messages.title)}
        </span>
      }
      description={intl.formatMessage(messages.description, { version: next })}
      extra={
        writable && (
          <div className="flex gap-2">
            {dirty && (
              <Button type="button" variant="ghost" onClick={() => setDraft(undefined)}>
                {intl.formatMessage(messages.discard)}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              disabled={!dirty || invalid}
              loading={saving}
              onClick={() => void save()}
            >
              {saving ? null : <LuSave aria-hidden />}
              {intl.formatMessage(messages.save)}
            </Button>
            <Button type="button" disabled={dirty} onClick={publish}>
              <LuUpload aria-hidden />
              {intl.formatMessage(messages.publish, { version: next })}
            </Button>
          </div>
        )
      }
    >
      <div className="flex flex-col gap-6">
        {profile.published > 0 && (
          <Alert role="note">
            <LuInfo aria-hidden />
            <AlertTitle>
              {changedKeys.length
                ? intl.formatMessage(messages.differs, { count: changedKeys.length, version })
                : intl.formatMessage(messages.same, { version })}
            </AlertTitle>
            {changedKeys.length > 0 && (
              <AlertDescription>
                <p className="m-0">
                  {changedKeys.map((key) => (
                    <span key={key}>
                      {intl.formatMessage(messages.differsText, {
                        key: <span className="font-mono text-xs">{key}</span>,
                        before: formatTermValue(baseline.get(key)),
                        after: formatTermValue(current.get(key)),
                      })}{" "}
                    </span>
                  ))}
                  {intl.formatMessage(messages.publishHint, { version: next })}
                </p>
              </AlertDescription>
            )}
          </Alert>
        )}
        <Section
          variant="plain"
          title={intl.formatMessage(messages.terms)}
          description={intl.formatMessage(messages.termsDescription)}
          flush
        >
          <OpsTable
            columns={[
              { key: "limit", label: intl.formatMessage(messages.limit), className: "w-[28%]" },
              {
                key: "baseline",
                label:
                  profile.published > 0
                    ? intl.formatMessage(messages.compared, { version })
                    : intl.formatMessage(messages.noVersion),
              },
              { key: "mode", label: intl.formatMessage(messages.mode), className: "w-[17%]" },
              { key: "value", label: intl.formatMessage(messages.value), className: "w-[24%]" },
              { key: "change", label: intl.formatMessage(messages.change) },
            ]}
          >
            {catalog.map((limit) => {
              const term = current.get(limit.key);
              return (
                <TableRow key={limit.key}>
                  <TableCell>
                    <CellText mono title={limit.key} sub={describe(limit)} />
                  </TableCell>
                  <TableCell>{formatTerm(baseline.get(limit.key))}</TableCell>
                  <TableCell>
                    {writable ? (
                      <TermModeSelect
                        limit={limit}
                        term={term}
                        unset={intl.formatMessage(messages.notSet)}
                        onChange={(next) => change(limit, next)}
                      />
                    ) : term?.mode ? (
                      modeLabel(term.mode)
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell>
                    {writable ? (
                      <TermValueInput
                        limit={limit}
                        term={term}
                        onChange={(next) => change(limit, next)}
                      />
                    ) : (
                      formatTermValue(term)
                    )}
                  </TableCell>
                  <TableCell>
                    {changedKeys.includes(limit.key) && (
                      <Badge variant="warning">{intl.formatMessage(messages.changed)}</Badge>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </OpsTable>
        </Section>
        <Section
          variant="plain"
          title={intl.formatMessage(messages.versions)}
          description={intl.formatMessage(messages.versionsDescription)}
          flush
        >
          <OpsTable
            columns={[
              { key: "version", label: intl.formatMessage(messages.version) },
              { key: "state", label: intl.formatMessage(messages.state) },
              { key: "terms", label: intl.formatMessage(messages.termCount), align: "right" },
              { key: "compare", label: intl.formatMessage(messages.compare), hidden: true },
            ]}
            empty={profile.versions.length ? undefined : intl.formatMessage(messages.noVersions)}
          >
            {profile.versions
              .toSorted((left, right) => right.version - left.version)
              .map((item) => (
                <TableRow key={item.id}>
                  <TableCell>v{item.version}</TableCell>
                  <TableCell>
                    <Badge variant={item.version === profile.published ? "default" : "secondary"}>
                      {intl.formatMessage(
                        item.version === profile.published ? messages.latest : messages.older,
                      )}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{item.terms.length}</TableCell>
                  <TableCell className="text-right">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-pressed={version === item.version}
                      disabled={version === item.version}
                      onClick={() => setCompared(item.version)}
                    >
                      {intl.formatMessage(
                        version === item.version ? messages.comparing : messages.compare,
                      )}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
          </OpsTable>
        </Section>
      </div>
    </DataLayout>
  );
}
