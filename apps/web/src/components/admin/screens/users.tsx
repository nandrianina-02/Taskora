"use client";

import { SENSITIVE_PERMISSIONS } from "@taskora/shared";
import { Badge, Button, Checkbox, Notice, Textarea } from "@taskora/ui";
import { changeCountrySchema, noteSchema, roleDefinitionSchema, userStatusSchema, verificationDecisionSchema } from "@taskora/validation";
import { ClipboardCheck, KeyRound, LogOut, MapPin, NotebookPen, Plus, UserCog, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import type { UseFormReturn } from "react-hook-form";
import type { z } from "zod";
import { ConfirmAction } from "@/components/app/confirm";
import { DataTable, Empty, ErrorState, Money, RowsSkeleton, Status } from "@/components/app/data";
import { revealedClass, useShowMore } from "@/components/app/show-more";
import { Block, Details, Metric, Metrics, PageHeader } from "@/components/app/page";
import { api } from "@/lib/api";
import type { PublicCountries } from "@/lib/api-types";
import { countryLabel, date, number } from "@/lib/format";
import { useZodForm } from "@/lib/forms";
import { useApi } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { FormDialog, useAdminAction, useSubmit } from "../form-dialog";
import { AdminLink, AreaField, BackLink, ChoiceFilter, DateTimeField, Filters, FormGrid, Mono, Person, Row, Rows, SearchFilter, SelectField, TextField, When, personName, useAdminHref, useList, useStatusOptions } from "../kit";
import type { Roles, UserFile, UserRow } from "../types";

const STATUSES = ["PENDING", "ACTIVE", "LIMITED", "SUSPENDED", "BANNED", "DELETED"] as const;
const RISKS = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;

/** Pays connus de la plateforme, pour les filtres et les changements de pays. */
export function useCountryOptions() {
  const locale = useLocale();
  const { data } = useApi<PublicCountries>("/public/countries");
  return (data ?? []).map((country) => ({ value: country.code, label: locale === "fr" ? country.nameFr : country.nameEn }));
}

export function UsersScreen() {
  const t = useTranslations("admin.users");
  const tStatus = useTranslations("status");
  const locale = useLocale();
  const router = useRouter();
  const to = useAdminHref();
  const list = useList<UserRow>("/admin/users", ["q", "status", "country", "risk", "role"]);
  const countries = useCountryOptions();
  const roles = useApi<Roles>("/admin/users/roles");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Filters>
        <SearchFilter label={t("search")} />
        <ChoiceFilter label={t("status")} name="status" options={useStatusOptions("user", STATUSES)} />
        <ChoiceFilter label={t("country")} name="country" options={countries} />
        <ChoiceFilter label={t("risk")} name="risk" options={useStatusOptions("risk", RISKS)} />
        <ChoiceFilter label={t("role")} name="role" options={(roles.data ?? []).map((role) => ({ value: role.code, label: locale === "fr" ? role.nameFr : role.nameEn }))} />
      </Filters>
      <DataTable
        rows={list.rows}
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        className={list.stale ? "opacity-50 transition-opacity" : undefined}
        rowKey={(row) => row.id}
        onRowClick={(row) => router.push(to(`/users/${row.id}`))}
        pagination={list.pagination}
        empty={<Empty icon={<Users />} title={t("empty")} />}
        columns={[
          { key: "person", header: t("member"), cell: (row) => <Person user={row} /> },
          { key: "country", header: t("country"), cell: (row) => countryLabel(row.country, locale) },
          { key: "status", header: t("status"), cell: (row) => <Status kind="user" value={row.status} /> },
          // Le risque faible est le cas courant : un badge par ligne noierait les comptes à surveiller.
          { key: "risk", header: t("risk"), cell: (row) => (row.riskLevel === "LOW" ? <span className="text-[13px] text-muted">{tStatus("risk.LOW")}</span> : <Status kind="risk" value={row.riskLevel} />) },
          { key: "roles", header: t("role"), cell: (row) => <span className="text-[13px] text-ink-2">{row.roles.filter((role) => role !== "USER").join(", ") || "—"}</span> },
          { key: "balance", header: t("available"), align: "right", cell: (row) => <Money micros={row.availableMicros} /> },
          { key: "activity", header: t("activity"), align: "right", cell: (row) => <span className="tabular text-[13px] text-muted">{t("activityValue", { conversions: row._count.conversions, withdrawals: row._count.withdrawals })}</span> },
          { key: "login", header: t("lastLogin"), cell: (row) => <When value={row.lastLoginAt} relativeTime /> },
        ]}
      />
    </>
  );
}

/* --- Fiche d'un membre ---------------------------------------------------- */

/** Les appareils bloqués d'abord : ce sont ceux sur lesquels l'équipe revient. */
/** Appareils montrés avant le « Voir plus » : les bloqués d'abord, puis les plus récents. */
const DEVICES_VISIBLE = 5;

function DevicesList({ devices }: { devices: UserFile["devices"] }) {
  const t = useTranslations("admin.users");
  const locale = useLocale();
  const ordered = [...devices].sort((a, b) => Number(Boolean(b.blockedAt)) - Number(Boolean(a.blockedAt)));
  const { shown, toggle } = useShowMore(ordered, DEVICES_VISIBLE);
  if (!devices.length) return <p className="border-y border-line py-5 text-sm text-muted">{t("noDevices")}</p>;
  return (
    <div>
      <Rows>
        {shown.map((device, index) => (
          <Row key={device.id} className={revealedClass(index, DEVICES_VISIBLE)} title={device.label} meta={<>{device.lastCountry ? countryLabel(device.lastCountry, locale) : "—"} · {t("seen", { first: date(device.firstSeenAt, locale, "day"), last: date(device.lastSeenAt, locale, "day") })}</>}>
            {device.blockedAt ? <Badge tone="danger">{t("blocked")}</Badge> : null}
          </Row>
        ))}
      </Rows>
      {toggle}
    </div>
  );
}

/**
 * Journal de sécurité du membre, avec les libellés que le membre voit
 * lui-même dans ses réglages : un code brut comme LOGIN_SUCCESS oblige à
 * deviner, et l'équipe doit parler du même évènement que le membre.
 */
function SecurityLog({ events }: { events: UserFile["security"] }) {
  const t = useTranslations("admin.users");
  const tCommon = useTranslations("common");
  const tType = useTranslations("member.settings.security.log.types");
  const locale = useLocale();
  const { shown, toggle } = useShowMore(events, 8);
  const label = (type: string) => (tType.has(type as Parameters<typeof tType>[0]) ? tType(type as Parameters<typeof tType>[0]) : type);
  const severity = (value: string) => (t.has(`severities.${value}` as Parameters<typeof t>[0]) ? t(`severities.${value}` as Parameters<typeof t>[0]) : value);
  return (
    <div>
      <DataTable
        rows={[...shown]}
        rowKey={(row) => row.id}
        empty={<p className="border-y border-line py-5 text-sm text-muted">{t("noSecurity")}</p>}
        columns={[
          { key: "type", header: t("event"), cell: (row) => <span className="text-sm text-ink">{label(row.type)}</span> },
          { key: "severity", header: t("severity"), cell: (row) => (row.severity === "INFO" ? <span className="text-[13px] text-muted">{severity(row.severity)}</span> : <Badge tone={row.severity === "WARNING" ? "warning" : "danger"}>{severity(row.severity)}</Badge>) },
          { key: "where", header: t("where"), cell: (row) => <span className="text-[13px] text-muted">{[row.country ? countryLabel(row.country, locale) : null, row.ip].filter(Boolean).join(" · ") || "—"}</span> },
          { key: "date", header: tCommon("date"), cell: (row) => <When value={row.createdAt} /> },
        ]}
      />
      {toggle}
    </div>
  );
}

export function UserScreen({ id }: { id: string }) {
  const t = useTranslations("admin.users");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const session = useSession();
  const { data, error, reload } = useApi<UserFile>(`/admin/users/${id}`);
  // Les rôles s'affichent par leur nom : « USER » est un code interne, pas un libellé.
  const roleList = useApi<Roles>("/admin/users/roles");
  const roleName = (code: string) => {
    const role = roleList.data?.find((item) => item.code === code);
    return role ? (locale === "fr" ? role.nameFr : role.nameEn) : code;
  };
  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <RowsSkeleton rows={8} />;
  const name = personName({ id: data.id, email: data.email, profile: data.profile });
  const wallet = data.wallet;
  return (
    <>
      <PageHeader
        back={<BackLink href="/users">{t("title")}</BackLink>}
        title={
          <span className="flex flex-wrap items-center gap-3">
            {name}
            <Status kind="user" value={data.status} />
          </span>
        }
        description={data.email}
        actions={<UserActions file={data} />}
      />
      {data.statusReason ? (
        <Notice tone={data.status === "ACTIVE" ? "info" : "warning"} title={t("statusReason")} className="mb-8">
          {data.statusReason}
          {data.suspendedUntil ? <> · {t("until", { date: date(data.suspendedUntil, locale, "long") })}</> : null}
        </Notice>
      ) : null}
      <div className="flex flex-col gap-12">
        {wallet ? (
          <Metrics>
            <Metric label={t("wallet.available")} value={<Money micros={wallet.availableMicros} />} />
            <Metric label={t("wallet.pending")} value={<Money micros={wallet.pendingMicros} />} />
            <Metric label={t("wallet.locked")} value={<Money micros={wallet.lockedMicros} />} />
            <Metric label={t("wallet.earned")} value={<Money micros={wallet.earnedMicros} />} tone="gain" />
            <Metric label={t("wallet.withdrawn")} value={<Money micros={wallet.withdrawnMicros} />} hint={t("wallet.withdrawals", { paid: wallet.withdrawalsPaid, open: wallet.withdrawalsOpen })} />
          </Metrics>
        ) : null}

        <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <Block title={t("identity")}>
            <Details
              rows={[
                { label: t("id"), value: <Mono>{data.id}</Mono> },
                { label: tCommon("email"), value: <>{data.email} {data.emailVerifiedAt ? <Badge tone="success">{t("verified")}</Badge> : <Badge>{t("notVerified")}</Badge>}</> },
                { label: t("phone"), value: data.profile?.phone ? <>{data.profile.phone} {data.profile.phoneVerifiedAt ? <Badge tone="success">{t("verified")}</Badge> : null}</> : "—" },
                { label: t("country"), value: countryLabel(data.country, locale) },
                { label: t("locale"), value: `${data.locale.toUpperCase()} · ${data.timezone}` },
                { label: t("birthDate"), value: data.birthDate ? date(data.birthDate, locale, "day") : "—" },
                { label: t("createdAt"), value: <When value={data.createdAt} style="long" /> },
                { label: t("lastLogin"), value: <When value={data.lastLoginAt} style="long" /> },
                { label: t("referredBy"), value: data.referredBy ? <AdminLink href={`/users/${data.referredBy.referrer.id}`}>{data.referredBy.referrer.email}</AdminLink> : "—" },
              ]}
            />
          </Block>
          <Block title={t("standing")}>
            <Details
              rows={[
                { label: t("risk"), value: <span className="flex items-center gap-2"><Status kind="risk" value={data.riskLevel} /><span className="tabular text-muted">{data.riskScore}</span></span> },
                { label: t("level"), value: t("levelValue", { level: data.level, xp: number(data.xp, locale) }) },
                { label: t("roles"), value: data.roles.map((code) => roleName(code)).join(", ") },
                { label: t("mfa"), value: data.mfaEnabledAt ? t("mfaOn", { date: date(data.mfaEnabledAt, locale, "day") }) : t("mfaOff") },
                { label: t("approvedAt"), value: <When value={data.approvedAt} style="long" /> },
                { label: t("withdrawalsLocked"), value: data.withdrawalsLockedUntil ? <When value={data.withdrawalsLockedUntil} style="long" /> : "—" },
                { label: t("walletStatus"), value: wallet ? <><Status kind="wallet" value={wallet.status} />{wallet.frozenReason ? <span className="text-muted"> · {wallet.frozenReason}</span> : null}</> : "—" },
              ]}
            />
          </Block>
        </div>

        <Block title={t("verifications")} actions={session.can("users.verify") ? <VerificationDialog userId={data.id} /> : null}>
          <DataTable
            rows={data.verifications}
            rowKey={(row) => row.id}
            empty={<p className="border-y border-line py-5 text-sm text-muted">{t("noVerifications")}</p>}
            columns={[
              { key: "type", header: t("type"), cell: (row) => <Status kind="verificationType" value={row.type} /> },
              { key: "status", header: tCommon("status"), cell: (row) => <Status kind="verification" value={row.status} /> },
              { key: "provider", header: t("provider"), cell: (row) => (row.provider ? <span className="text-[13px]">{row.provider}{row.providerRef ? <Mono className="ml-1.5">{row.providerRef}</Mono> : null}</span> : "—") },
              { key: "reason", header: tCommon("reason"), cell: (row) => <span className="text-[13px] text-ink-2">{row.reason ?? "—"}</span> },
              { key: "date", header: tCommon("date"), cell: (row) => <When value={row.completedAt ?? row.createdAt} /> },
            ]}
          />
        </Block>

        <Notes userId={data.id} notes={data.notes} canWrite={session.can("users.manage")} />

        {/* Côte à côte sur grand écran : deux listes souvent courtes n'ont pas à occuper chacune une bande pleine largeur. */}
        <div className="grid gap-12 2xl:grid-cols-2">
          <Block title={t("withdrawals")}>
            <DataTable
              rows={data.withdrawals}
              rowKey={(row) => row.id}
              empty={<p className="border-y border-line py-5 text-sm text-muted">{t("noWithdrawals")}</p>}
              columns={[
                { key: "ref", header: tCommon("reference"), cell: (row) => <AdminLink href={`/withdrawals/${row.id}`} className="font-mono text-[13px]">{row.reference}</AdminLink> },
                { key: "channel", header: t("channel"), cell: (row) => <span className="text-[13px]">{row.channelCode} · <Mono>{row.destinationMask}</Mono></span> },
                { key: "status", header: tCommon("status"), cell: (row) => <Status kind="withdrawal" value={row.status} /> },
                { key: "amount", header: tCommon("amount"), align: "right", cell: (row) => <Money micros={row.amountMicros} /> },
                { key: "date", header: tCommon("date"), cell: (row) => <When value={row.createdAt} /> },
              ]}
            />
          </Block>

          <Block title={t("conversions")}>
            <DataTable
              rows={data.conversions}
              rowKey={(row) => row.id}
              empty={<p className="border-y border-line py-5 text-sm text-muted">{t("noConversions")}</p>}
              columns={[
                { key: "ref", header: tCommon("reference"), cell: (row) => <AdminLink href={`/conversions/${row.id}`} className="font-mono text-[13px]">{row.reference}</AdminLink> },
                { key: "offer", header: t("mission"), cell: (row) => <span className="flex flex-col"><span className="truncate">{row.offerTitle}</span><span className="text-xs text-muted">{row.partner.name}</span></span> },
                { key: "status", header: tCommon("status"), cell: (row) => <Status kind="conversion" value={row.status} /> },
                { key: "reward", header: t("reward"), align: "right", cell: (row) => (row.reward ? <Money micros={row.reward.userMicros} /> : "—") },
                { key: "date", header: tCommon("date"), cell: (row) => <When value={row.occurredAt} /> },
              ]}
            />
          </Block>
        </div>

        <div className="grid gap-12 lg:grid-cols-2">
          <Block title={t("methods")}>
            {data.methods.length ? (
              <Rows>
                {data.methods.map((method) => (
                  <Row key={method.id} title={<>{method.channelCode} · <Mono>{method.destinationMask}</Mono></>} meta={<>{method.holderName} · {date(method.createdAt, locale, "day")}</>}>
                    {method.isPrimary ? <Badge tone="info">{t("primary")}</Badge> : null}
                    {method.archivedAt ? <Badge>{t("archived")}</Badge> : null}
                  </Row>
                ))}
              </Rows>
            ) : (
              <p className="border-y border-line py-5 text-sm text-muted">{t("noMethods")}</p>
            )}
          </Block>
          <Block title={t("devices")}>
            <DevicesList devices={data.devices} />
          </Block>
        </div>

        {data.fraudEvents.length || data.assessments.length ? (
          <Block title={t("risks")} description={t("risksHint")}>
            <DataTable
              rows={[
                ...data.fraudEvents.map((event) => ({ id: event.id, kind: "alert" as const, type: event.type, level: event.level, score: event.score, status: event.status, at: event.createdAt })),
                ...data.assessments.map((row) => ({ id: row.id, kind: "assessment" as const, type: row.trigger, level: row.level, score: row.score, status: null as string | null, at: row.createdAt })),
              ].sort((a, b) => b.at.localeCompare(a.at))}
              rowKey={(row) => row.id}
              columns={[
                { key: "type", header: t("type"), cell: (row) => <Mono>{row.type}</Mono> },
                { key: "level", header: t("risk"), cell: (row) => <Status kind="risk" value={row.level} /> },
                { key: "score", header: t("score"), align: "right", cell: (row) => <span className="tabular">{row.score}</span> },
                { key: "status", header: tCommon("status"), cell: (row) => (row.status ? <Status kind="fraud" value={row.status} /> : <span className="text-muted">{t("assessment")}</span>) },
                { key: "date", header: tCommon("date"), cell: (row) => <When value={row.at} /> },
              ]}
            />
          </Block>
        ) : null}

        <Block title={t("security")}>
          <SecurityLog events={data.security} />
        </Block>

        <div className="grid gap-12 lg:grid-cols-3">
          <Block title={t("tickets")}>
            {data.tickets.length ? (
              <Rows>
                {data.tickets.map((ticket) => (
                  <Row key={ticket.id} title={<AdminLink href={`/support/${ticket.id}`}>{ticket.subject}</AdminLink>} meta={<>{ticket.reference} · {date(ticket.lastMessageAt, locale, "day")}</>}>
                    <Status kind="ticket" value={ticket.status} />
                  </Row>
                ))}
              </Rows>
            ) : (
              <p className="border-y border-line py-5 text-sm text-muted">{t("none")}</p>
            )}
          </Block>
          <Block title={t("disputes")}>
            {data.disputes.length ? (
              <Rows>
                {data.disputes.map((dispute) => (
                  <Row key={dispute.id} title={dispute.subject} meta={<>{dispute.reference} · {date(dispute.createdAt, locale, "day")}</>}>
                    <Status kind="dispute" value={dispute.status} />
                  </Row>
                ))}
              </Rows>
            ) : (
              <p className="border-y border-line py-5 text-sm text-muted">{t("none")}</p>
            )}
          </Block>
          <Block title={t("adjustments")} actions={session.can("adjustments.request") ? <AdminLink href={`/finance/adjustments?userId=${data.id}`} className="text-sm">{t("proposeAdjustment")}</AdminLink> : null}>
            {data.adjustments.length ? (
              <Rows>
                {data.adjustments.map((adjustment) => (
                  <Row key={adjustment.id} title={<Money micros={adjustment.amountMicros} sign />} meta={adjustment.reason}>
                    <Status kind="adjustment" value={adjustment.status} />
                  </Row>
                ))}
              </Rows>
            ) : (
              <p className="border-y border-line py-5 text-sm text-muted">{t("none")}</p>
            )}
          </Block>
        </div>
      </div>
    </>
  );
}

function UserActions({ file }: { file: UserFile }) {
  const t = useTranslations("admin.users");
  const session = useSession();
  const { attempt } = useAdminAction();
  const refresh = `/admin/users`;
  return (
    <>
      {session.can("users.manage") ? <StatusDialog file={file} /> : null}
      {session.can("users.manage") ? <CountryDialog file={file} /> : null}
      {session.can("roles.manage") ? <RolesDialog file={file} /> : null}
      {session.can("users.manage") ? (
        <ConfirmAction
          trigger={
            <Button variant="secondary" size="sm">
              <LogOut />
              {t("revoke")}
            </Button>
          }
          title={t("revokeTitle")}
          description={t("revokeBody")}
          confirmLabel={t("revoke")}
          danger
          onConfirm={() => attempt(() => api<{ revoked: number }>(`/admin/users/${file.id}/sessions/revoke`, { method: "POST" }), { success: t("revoked"), refresh })}
        />
      ) : null}
    </>
  );
}

/**
 * Changement de statut, toujours motivé : le motif est conservé et montré au
 * membre (CDC 12). Une suspension peut porter une date de fin.
 */
function StatusDialog({ file }: { file: UserFile }) {
  const t = useTranslations("admin.users");
  const statuses = useStatusOptions("user", ["ACTIVE", "LIMITED", "SUSPENDED", "BANNED"]);
  return (
    <FormDialog
      trigger={
        <Button size="sm">
          <UserCog />
          {t("changeStatus")}
        </Button>
      }
      title={t("changeStatus")}
      description={t("changeStatusHint")}
      schema={userStatusSchema}
      defaults={{ status: file.status === "PENDING" || file.status === "DELETED" ? "ACTIVE" : file.status, reason: "", until: undefined }}
      onSubmit={(values) => api(`/admin/users/${file.id}/status`, { method: "POST", body: values })}
      submitLabel={t("apply")}
      success={t("statusChanged")}
      refresh="/admin/users"
    >
      {(form) => (
        <>
          <SelectField form={form} name="status" label={t("status")} options={statuses} />
          <AreaField form={form} name="reason" label={t("reasonShown")} rows={3} />
          <DateTimeField form={form} name="until" label={t("suspendedUntil")} hint={t("suspendedUntilHint")} optional />
        </>
      )}
    </FormDialog>
  );
}

function CountryDialog({ file }: { file: UserFile }) {
  const t = useTranslations("admin.users");
  const countries = useCountryOptions();
  return (
    <FormDialog
      trigger={
        <Button size="sm" variant="secondary">
          <MapPin />
          {t("changeCountry")}
        </Button>
      }
      title={t("changeCountry")}
      description={t("changeCountryHint")}
      schema={changeCountrySchema}
      defaults={{ country: file.country, reason: "" }}
      onSubmit={(values) => api(`/admin/users/${file.id}/country`, { method: "POST", body: values })}
      submitLabel={t("apply")}
      success={t("countryChanged")}
      refresh="/admin/users"
    >
      {(form) => (
        <>
          <SelectField form={form} name="country" label={t("country")} options={countries.length ? countries : [{ value: file.country, label: file.country }]} />
          <AreaField form={form} name="reason" label={t("reasonInternal")} rows={3} />
        </>
      )}
    </FormDialog>
  );
}

/** Rôles du compte : une case par rôle, « USER » restant toujours présent. */
function RolesDialog({ file }: { file: UserFile }) {
  const t = useTranslations("admin.users");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const roles = useApi<Roles>("/admin/users/roles");
  const { attempt } = useAdminAction();
  const [selected, setSelected] = useState<string[] | null>(null);
  const current = selected ?? file.roles;
  return (
    <ConfirmAction
      trigger={
        <Button size="sm" variant="secondary" onClick={() => setSelected(file.roles)}>
          <KeyRound />
          {t("editRoles")}
        </Button>
      }
      title={t("editRoles")}
      description={t("editRolesHint")}
      confirmLabel={tCommon("save")}
      onConfirm={() => attempt(() => api(`/admin/users/${file.id}/roles`, { method: "PUT", body: { roles: current.length ? current : ["USER"] } }), { success: t("rolesSaved"), refresh: "/admin/users" })}
    >
      <ul className="border-t border-line">
        {(roles.data ?? []).map((role) => (
          <li key={role.code} className="border-b border-line">
            <label className="flex items-start gap-3 py-3 text-sm">
              <Checkbox
                className="mt-0.5"
                checked={current.includes(role.code)}
                onChange={(event) => setSelected(event.target.checked ? [...current, role.code] : current.filter((code) => code !== role.code))}
              />
              <span>
                <span className="font-medium text-ink">{locale === "fr" ? role.nameFr : role.nameEn}</span>
                <span className="ml-2 font-mono text-xs text-muted">{role.code}</span>
                {role.description ? <span className="mt-0.5 block text-[13px] text-muted">{role.description}</span> : null}
              </span>
            </label>
          </li>
        ))}
      </ul>
    </ConfirmAction>
  );
}

function VerificationDialog({ userId }: { userId: string }) {
  const t = useTranslations("admin.users");
  const types = useStatusOptions("verificationType", ["PHONE", "IDENTITY", "ACCOUNT"]);
  const statuses = useStatusOptions("verification", ["APPROVED", "REJECTED", "PENDING"]);
  return (
    <FormDialog
      trigger={
        <Button size="sm" variant="secondary">
          <ClipboardCheck />
          {t("decideVerification")}
        </Button>
      }
      title={t("decideVerification")}
      description={t("decideVerificationHint")}
      schema={verificationDecisionSchema}
      defaults={{ type: "IDENTITY", status: "APPROVED", reason: "", provider: "", providerRef: "" }}
      onSubmit={(values) => api(`/admin/users/${userId}/verification`, { method: "POST", body: values })}
      submitLabel={t("apply")}
      success={t("verificationSaved")}
      refresh="/admin/users"
    >
      {(form) => (
        <>
          <FormGrid>
            <SelectField form={form} name="type" label={t("type")} options={types} />
            <SelectField form={form} name="status" label={t("decision")} options={statuses} />
          </FormGrid>
          <AreaField form={form} name="reason" label={t("reasonShown")} rows={3} />
          <FormGrid>
            <TextField form={form} name="provider" label={t("provider")} optional />
            <TextField form={form} name="providerRef" label={t("providerRef")} optional />
          </FormGrid>
        </>
      )}
    </FormDialog>
  );
}

/** Notes internes : jamais visibles du membre, toujours signées et datées. */
function Notes({ userId, notes, canWrite }: { userId: string; notes: UserFile["notes"]; canWrite: boolean }) {
  const t = useTranslations("admin.users");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const form = useZodForm(noteSchema, { body: "" });
  const close = () => {
    form.reset({ body: "" });
    setOpen(false);
  };
  const submit = useSubmit(form, (values) => api(`/admin/users/${userId}/notes`, { method: "POST", body: values }), { success: t("noteAdded"), refresh: "/admin/users" });
  const error = form.formState.errors.body?.message;
  return (
    <Block
      title={t("notes")}
      description={t("notesHint")}
      actions={
        canWrite && !open ? (
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            <NotebookPen />
            {t("addNote")}
          </Button>
        ) : null
      }
    >
      {canWrite && open ? (
        <form onSubmit={submit(close)} className="animate-fade mb-5 flex flex-col gap-2" noValidate>
          <label htmlFor="note" className="sr-only">
            {t("newNote")}
          </label>
          <Textarea id="note" rows={3} placeholder={t("newNote")} aria-invalid={error ? true : undefined} {...form.register("body")} />
          <div className="flex gap-2">
            <Button type="button" size="sm" variant="ghost" disabled={form.formState.isSubmitting} onClick={close}>
              {tCommon("cancel")}
            </Button>
            <Button type="submit" size="sm" pending={form.formState.isSubmitting}>
              {t("saveNote")}
            </Button>
          </div>
        </form>
      ) : null}
      {notes.length ? (
        <Rows>
          {notes.map((note) => (
            <li key={note.id} className="border-b border-line py-3.5">
              <p className="whitespace-pre-line text-sm text-ink">{note.body}</p>
              <p className="mt-1 text-xs text-muted">
                {note.author} · {date(note.createdAt, locale, "long")}
              </p>
            </li>
          ))}
        </Rows>
      ) : (
        <p className="border-y border-line py-5 text-sm text-muted">{t("noNotes")}</p>
      )}
    </Block>
  );
}

/* --- Rôles et permissions (CDC 2.5) --------------------------------------- */

const PERMISSION_GROUPS: { key: string; codes: string[] }[] = [
  { key: "steer", codes: ["dashboard.read", "reports.read"] },
  { key: "people", codes: ["users.read", "users.manage", "users.verify", "roles.manage", "support.read", "support.reply", "disputes.read", "disputes.manage"] },
  { key: "catalog", codes: ["partners.read", "partners.manage", "partners.secrets", "offers.read", "offers.manage", "tasks.manage", "submissions.review", "conversions.read", "conversions.manage"] },
  { key: "money", codes: ["wallets.read", "adjustments.request", "adjustments.approve", "withdrawals.read", "withdrawals.review", "withdrawals.pay", "finance.read", "finance.manage", "growth.manage"] },
  { key: "risk", codes: ["fraud.read", "fraud.manage"] },
  { key: "system", codes: ["content.manage", "settings.read", "settings.manage", "settings.financial", "audit.read", "system.manage"] },
];

export function RolesScreen() {
  const t = useTranslations("admin.roles");
  const tUsers = useTranslations("admin.users");
  const locale = useLocale();
  const session = useSession();
  const { data, error, reload } = useApi<Roles>("/admin/users/roles");
  return (
    <>
      <PageHeader
        back={<BackLink href="/users">{tUsers("title")}</BackLink>}
        title={t("title")}
        description={t("description")}
        actions={session.can("roles.manage") ? <RoleDialog /> : null}
      />
      {error && !data ? <ErrorState error={error} onRetry={reload} /> : null}
      {!data && !error ? <RowsSkeleton /> : null}
      {data ? (
        <Rows>
          {data.map((role) => (
            <Row
              key={role.code}
              title={
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{locale === "fr" ? role.nameFr : role.nameEn}</span>
                  <Mono className="text-xs">{role.code}</Mono>
                  {role.system ? <Badge>{t("system")}</Badge> : null}
                </span>
              }
              meta={
                <>
                  {role.description ? <span className="block">{role.description}</span> : null}
                  <span>{t("summary", { users: role.users, permissions: role.permissions.length })}</span>
                </>
              }
            >
              {session.can("roles.manage") && role.code !== "USER" ? <RoleDialog role={role} /> : null}
            </Row>
          ))}
        </Rows>
      ) : null}
    </>
  );
}

function RoleDialog({ role }: { role?: Roles[number] }) {
  const t = useTranslations("admin.roles");
  const tCommon = useTranslations("common");
  return (
    <FormDialog
      wide
      trigger={
        role ? (
          <Button size="sm" variant="secondary">
            {tCommon("edit")}
          </Button>
        ) : (
          <Button size="sm">
            <Plus />
            {t("create")}
          </Button>
        )
      }
      title={role ? t("editTitle", { code: role.code }) : t("create")}
      description={t("dialogHint")}
      schema={roleDefinitionSchema}
      defaults={{ code: role?.code ?? "", nameFr: role?.nameFr ?? "", nameEn: role?.nameEn ?? "", description: role?.description ?? "", permissions: role?.permissions ?? [] }}
      onSubmit={(values) => api("/admin/users/roles", { method: "PUT", body: values })}
      submitLabel={tCommon("save")}
      success={t("saved")}
      refresh="/admin/users/roles"
    >
      {(form) => (
        <>
          <FormGrid>
            <TextField form={form} name="code" label={t("code")} hint={t("codeHint")} />
            <TextField form={form} name="description" label={t("descriptionField")} optional />
            <TextField form={form} name="nameFr" label={t("nameFr")} />
            <TextField form={form} name="nameEn" label={t("nameEn")} />
          </FormGrid>
          <PermissionPicker form={form} />
        </>
      )}
    </FormDialog>
  );
}

function PermissionPicker({ form }: { form: UseFormReturn<z.input<typeof roleDefinitionSchema>, unknown, z.output<typeof roleDefinitionSchema>> }) {
  const t = useTranslations("admin.roles");
  const tShell = useTranslations("admin.shell.groups");
  const tPermission = useTranslations("admin.permissions");
  return (
    <fieldset className="flex flex-col gap-5">
      <legend className="mb-2 text-sm font-medium text-ink">{t("permissions")}</legend>
      {PERMISSION_GROUPS.map((group) => (
        <div key={group.key}>
          <p className="mb-1 text-xs font-medium text-muted">{tShell(group.key as Parameters<typeof tShell>[0])}</p>
          <div className="grid gap-x-6 sm:grid-cols-2">
            {group.codes.map((code) => {
              const key = code.replace(".", "_") as Parameters<typeof tPermission>[0];
              return (
                <label key={code} className="flex items-start gap-2.5 border-b border-line py-2 text-sm">
                  <input type="checkbox" value={code} className="mt-0.5 size-4 shrink-0 accent-[var(--accent)]" {...form.register("permissions")} />
                  <span>
                    <span className="flex items-center gap-1.5 text-ink">
                      {tPermission.has(key) ? tPermission(key) : code}
                      {(SENSITIVE_PERMISSIONS as readonly string[]).includes(code) ? <KeyRound className="size-3.5 text-danger" aria-label={t("sensitive")} /> : null}
                    </span>
                    <span className="block font-mono text-[11px] text-muted">{code}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      ))}
    </fieldset>
  );
}

