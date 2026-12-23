"use client";

import { Badge, Button, Checkbox, Field, Input, Notice, Textarea, cn, toast } from "@taskora/ui";
import { CATEGORY_CODES, COMPLIANCE_ITEMS } from "@taskora/shared";
import { partnerSchema, partnerStatusSchema, partnerUpdateSchema } from "@taskora/validation";
import { CircleCheck, CircleDashed, Copy, ExternalLink, Handshake, KeyRound, Plug, Plus, Power, RefreshCw, Save } from "lucide-react";
import NextLink from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useState, type FormEvent, type ReactNode } from "react";
import { useWatch, type UseFormReturn } from "react-hook-form";
import type { z } from "zod";
import { DataTable, Empty, ErrorState, Money, RowsSkeleton, Status } from "@/components/app/data";
import { Block, Details, Metric, Metrics, PageHeader } from "@/components/app/page";
import { api } from "@/lib/api";
import { useZodForm } from "@/lib/forms";
import { invalidate, useApi } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { FormDialog, useAdminAction, useAdminErrorText, useSubmit } from "../form-dialog";
import { AdminLink, AreaField, BackLink, CheckField, FormGrid, ListField, Mono, Row, Rows, SelectField, TextField, When, useAdminHref, useStatusOptions } from "../kit";
import type { Adapter, FieldSpec, PartnerFile, Partners } from "../types";

const STATUSES = ["DRAFT", "TESTING", "ACTIVE", "PAUSED", "DISABLED"] as const;

/** États écrits par le test de connexion et la synchronisation (packages/core). */
function Connection({ value }: { value: string }) {
  const t = useTranslations("admin.partners.connection");
  const known = ["OK", "FAILED", "UNKNOWN"].includes(value);
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-[13px]", value === "OK" ? "text-ink" : value === "FAILED" ? "text-danger" : "text-muted")}>
      <span className={cn("size-1.5 rounded-full", value === "OK" ? "bg-gain" : value === "FAILED" ? "bg-danger" : "bg-line-strong")} aria-hidden="true" />
      {known ? t(value as "OK" | "FAILED" | "UNKNOWN") : value}
    </span>
  );
}

export function PartnersScreen() {
  const t = useTranslations("admin.partners");
  const router = useRouter();
  const to = useAdminHref();
  const session = useSession();
  const { data, error, loading, reload } = useApi<Partners>("/admin/partners");
  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          session.can("partners.manage") ? (
            <Button asChild>
              <NextLink href={to("/partners/new")}>
                <Plus />
                {t("create")}
              </NextLink>
            </Button>
          ) : null
        }
      />
      <DataTable
        rows={data}
        loading={loading}
        error={error}
        onRetry={reload}
        rowKey={(row) => row.id}
        onRowClick={(row) => router.push(to(`/partners/${row.id}`))}
        empty={<Empty icon={<Handshake />} title={t("empty")} />}
        columns={[
          {
            key: "name",
            header: t("partner"),
            cell: (row) => (
              <span className="flex flex-col">
                <span className="font-medium text-ink">{row.name}</span>
                <span className="font-mono text-xs text-muted">
                  {/* Le connecteur ne s'affiche que s'il diffère de l'identifiant : « adgem · adgem » n'apprend rien. */}
                  {[row.slug, row.adapter !== row.slug && !row.internal ? row.adapter : null, row.internal ? t("internal") : null].filter(Boolean).join(" · ")}
                </span>
              </span>
            ),
          },
          { key: "status", header: t("status"), cell: (row) => <Status kind="partner" value={row.status} /> },
          { key: "connection", header: t("connectionLabel"), cell: (row) => <Connection value={row.connectionStatus} /> },
          { key: "sync", header: t("lastSync"), cell: (row) => (row.lastSyncError ? <span className="text-[13px] text-danger" title={row.lastSyncError}>{t("syncError")}</span> : <When value={row.lastSyncAt} relativeTime />) },
          { key: "compliance", header: t("compliance"), cell: (row) => (row.complianceConfirmedAt ? <Badge tone="success">{t("complianceDone")}</Badge> : <Badge tone="warning">{t("complianceTodo")}</Badge>) },
          { key: "offers", header: t("offers"), align: "right", cell: (row) => <span className="tabular">{row.activeOffers}</span> },
          { key: "hold", header: t("holdDays"), align: "right", cell: (row) => <span className="tabular">{row.holdDays}</span> },
        ]}
      />
    </>
  );
}

/* --- Création -------------------------------------------------------------- */

type PartnerForm = UseFormReturn<z.input<typeof partnerSchema>, unknown, z.output<typeof partnerSchema>>;
type PartnerUpdateForm = UseFormReturn<z.input<typeof partnerUpdateSchema>, unknown, z.output<typeof partnerUpdateSchema>>;

/** Champs communs à la création et à la modification d'un partenaire. */
function PartnerFields({ form, adapter }: { form: PartnerForm | PartnerUpdateForm; adapter?: Adapter | PartnerFile["adapterInfo"] }) {
  const t = useTranslations("admin.partners.form");
  const tCategory = useTranslations("categories");
  const locale = useLocale();
  // Les deux formulaires partagent ces champs ; le type le plus large suffit à les relier.
  const f = form as PartnerUpdateForm;
  return (
    <>
      <FormGrid>
        <TextField form={f} name="name" label={t("name")} />
        <TextField form={f} name="websiteUrl" label={t("website")} type="url" optional />
        <TextField form={f} name="logoUrl" label={t("logo")} type="url" optional />
        <FormGrid className="grid-cols-2">
          <TextField form={f} name="syncIntervalMinutes" label={t("syncInterval")} type="number" />
          <TextField form={f} name="holdDays" label={t("holdDays")} type="number" hint={t("holdDaysHint")} />
        </FormGrid>
      </FormGrid>
      <AreaField form={f} name="description" label={t("description")} optional rows={3} />
      <CheckField form={f} name="allCountries" label={t("allCountries")} hint={t("allCountriesHint")} />
      <ListField form={f} name="countries" label={t("countries")} hint={t("countriesHint")} optional />
      <fieldset>
        <legend className="mb-2 text-sm font-medium text-ink">{t("categories")}</legend>
        <div className="grid gap-x-6 sm:grid-cols-3">
          {CATEGORY_CODES.map((code) => (
            <label key={code} className="flex items-center gap-2.5 border-b border-line py-2 text-sm text-ink">
              <input type="checkbox" value={code} className="size-4 accent-[var(--accent)]" {...f.register("categories")} />
              {tCategory(code)}
            </label>
          ))}
        </div>
      </fieldset>
      <ListField form={f} name="allowedIps" label={t("allowedIps")} hint={t("allowedIpsHint")} upper={false} multiline optional />
      {adapter?.settings.length ? (
        <fieldset className="flex flex-col gap-4">
          <legend className="mb-2 text-sm font-medium text-ink">{t("settings")}</legend>
          <FormGrid>
            {adapter.settings.map((spec) => (
              <TextField
                key={spec.key}
                form={f}
                name={`settings.${spec.key}`}
                label={locale === "fr" ? spec.labelFr : spec.labelEn}
                hint={locale === "fr" ? spec.helpFr : spec.helpEn}
                optional={!spec.required}
              />
            ))}
          </FormGrid>
        </fieldset>
      ) : null}
    </>
  );
}

export function PartnerNewScreen() {
  const t = useTranslations("admin.partners");
  const router = useRouter();
  const to = useAdminHref();
  const adapters = useApi<Adapter[]>("/admin/partners/adapters");
  const form = useZodForm(partnerSchema, {
    slug: "",
    adapter: "",
    name: "",
    description: "",
    logoUrl: "",
    websiteUrl: "",
    syncIntervalMinutes: 60,
    holdDays: 7,
    allCountries: false,
    countries: [],
    categories: [],
    allowedIps: [],
    settings: {},
  });
  // Le connecteur choisi décide des réglages propres à afficher.
  const adapterKey = useWatch({ control: form.control, name: "adapter" });
  const adapter = adapters.data?.find((item) => item.key === adapterKey);
  const submit = useSubmit(
    form,
    async (values) => {
      const created = await api<{ id: string }>("/admin/partners", { method: "POST", body: values });
      router.push(to(`/partners/${created.id}`));
    },
    { success: t("created"), refresh: "/admin/partners" },
  );
  return (
    <>
      <PageHeader back={<BackLink href="/partners">{t("title")}</BackLink>} title={t("create")} description={t("createHint")} />
      {adapters.error && !adapters.data ? <ErrorState error={adapters.error} onRetry={adapters.reload} /> : null}
      <form onSubmit={submit()} className="animate-rise flex max-w-3xl flex-col gap-6" noValidate>
        <FormGrid>
          <SelectField
            form={form}
            name="adapter"
            label={t("form.adapter")}
            options={[{ value: "", label: t("form.chooseAdapter") }, ...(adapters.data ?? []).map((item) => ({ value: item.key, label: item.name }))]}
          />
          <TextField form={form} name="slug" label={t("form.slug")} hint={t("form.slugHint")} />
        </FormGrid>
        {adapter ? <AdapterSummary adapter={adapter} /> : null}
        <PartnerFields form={form} adapter={adapter} />
        <div className="flex gap-3 border-t border-line pt-6">
          <Button type="submit" pending={form.formState.isSubmitting}>
            <Plus />
            {t("create")}
          </Button>
        </div>
      </form>
    </>
  );
}

function AdapterSummary({ adapter }: { adapter: Adapter | PartnerFile["adapterInfo"] }) {
  const t = useTranslations("admin.partners.adapter");
  const capabilities = (Object.keys(adapter.capabilities) as (keyof Adapter["capabilities"])[]).filter((key) => adapter.capabilities[key]);
  return (
    <div className="border-y border-line py-4 text-sm">
      <p className="text-ink">
        {adapter.name}
        {adapter.documentationUrl ? (
          <a href={adapter.documentationUrl} target="_blank" rel="noreferrer" className="ml-3 inline-flex items-center gap-1 text-accent hover:underline">
            {t("documentation")}
            <ExternalLink className="size-3.5" aria-hidden="true" />
          </a>
        ) : null}
      </p>
      <p className="mt-1 text-muted">
        {t("capabilities", { list: capabilities.length ? capabilities.map((key) => t(`capability.${key}`)).join(", ") : "—" })} · {t("credentials", { count: adapter.credentials.length })}
      </p>
    </div>
  );
}

/* --- Fiche ----------------------------------------------------------------- */

export function PartnerScreen({ id }: { id: string }) {
  const t = useTranslations("admin.partners");
  const tCommon = useTranslations("common");
  const tCategory = useTranslations("categories");
  const locale = useLocale();
  const session = useSession();
  const { attempt } = useAdminAction();
  const { data, error, reload } = useApi<PartnerFile>(`/admin/partners/${id}`);
  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <RowsSkeleton rows={8} />;
  const refresh = "/admin/partners";
  const missing = data.adapterInfo.credentials.filter((spec) => spec.required && !data.credentials.some((item) => item.key === spec.key));
  const conversions = Object.entries(data.stats.conversions);
  // Un test réussi qui n'a rien pu interroger laisse l'état « inconnu » : la
  // preuve attendue est alors une notification signée (packages/core).
  const unverified = data.connectionStatus === "UNKNOWN" && Boolean(data.connectionCheckedAt);
  return (
    <>
      <PageHeader
        back={<BackLink href="/partners">{t("title")}</BackLink>}
        title={
          <span className="flex flex-wrap items-center gap-3">
            {data.name}
            <Status kind="partner" value={data.status} />
          </span>
        }
        description={
          <span className="font-mono text-[13px]">
            {data.slug} · {data.adapter}
          </span>
        }
        actions={
          session.can("partners.manage") ? (
            <>
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  void attempt(async () => {
                    const result = await api<{ ok: boolean; detail: string; verified?: boolean }>(`/admin/partners/${id}/test`, { method: "POST" });
                    if (result.ok && result.verified === false) toast.info(t("testUnverified"));
                    else if (result.ok) toast.success(t("testOk"));
                    else toast.error(t("testFailed", { detail: result.detail }));
                  }, { refresh })
                }
              >
                <Plug />
                {t("test")}
              </Button>
              <Button size="sm" variant="secondary" onClick={() => void attempt(() => api(`/admin/partners/${id}/sync`, { method: "POST" }), { success: t("syncQueued"), refresh })}>
                <RefreshCw />
                {t("sync")}
              </Button>
              <StatusDialog file={data} />
            </>
          ) : null
        }
      />

      {data.status !== "ACTIVE" && !data.internal ? (
        <Notice tone="info" title={t("activationTitle")} className="mb-8">
          <ul className="mt-1 flex flex-col gap-1">
            <Requirement done={missing.length === 0}>{missing.length ? t("needKeys", { keys: missing.map((spec) => (locale === "fr" ? spec.labelFr : spec.labelEn)).join(", ") }) : t("keysOk")}</Requirement>
            {unverified ? (
              <Requirement done={data.signedTest}>{t("needSignedTest")}</Requirement>
            ) : (
              <Requirement done={data.connectionStatus === "OK"}>{t("needConnection")}</Requirement>
            )}
            {data.unsignedFields.length ? <Requirement done={data.allowedIps.length > 0}>{t("needSenders")}</Requirement> : null}
            <Requirement done={Boolean(data.complianceConfirmedAt)}>{t("needCompliance")}</Requirement>
          </ul>
        </Notice>
      ) : null}

      <div className="flex flex-col gap-12">
        <Metrics>
          <Metric label={t("stats.offers")} value={data.stats.offers} />
          <Metric label={t("stats.gross")} value={<Money micros={data.stats.grossMicros} />} />
          <Metric label={t("stats.commission")} value={<Money micros={data.stats.commissionMicros} />} tone="gain" />
          <Metric label={t("stats.receivable")} value={<Money micros={data.stats.receivableMicros} />} />
          <Metric label={t("stats.unconfirmed")} value={<Money micros={data.stats.unconfirmedMicros} />} hint={conversions.map(([status, count]) => `${count} ${status.toLowerCase()}`).join(" · ") || undefined} />
        </Metrics>

        <div className="grid gap-12 lg:grid-cols-2">
          <Block title={t("connectionTitle")}>
            <Details
              rows={[
                { label: t("connectionLabel"), value: <Connection value={data.connectionStatus} /> },
                { label: t("checkedAt"), value: <When value={data.connectionCheckedAt} style="long" /> },
                { label: t("lastSync"), value: <When value={data.lastSyncAt} style="long" /> },
                { label: t("lastError"), value: data.lastSyncError ? <span className="text-danger">{data.lastSyncError}</span> : "—" },
                { label: t("failures"), value: <span className="tabular">{data.consecutiveFailures}</span> },
                { label: t("webhookUrl"), value: <CopyValue value={data.webhookUrl} /> },
                { label: t("callbackUrl"), value: <CopyValue value={data.callbackUrl} /> },
              ]}
            />
          </Block>
          <Block title={t("profile")}>
            <Details
              rows={[
                { label: t("adapter.name"), value: <AdapterSummary adapter={data.adapterInfo} /> },
                { label: t("form.holdDays"), value: t("days", { count: data.holdDays }) },
                { label: t("form.syncInterval"), value: t("minutes", { count: data.syncIntervalMinutes }) },
                { label: t("form.countries"), value: data.allCountries ? t("allCountries") : data.countries.filter((row) => row.enabled).map((row) => row.country).join(", ") || "—" },
                { label: t("form.categories"), value: data.categories.filter((row) => row.enabled).map((row) => tCategory(row.categoryCode as (typeof CATEGORY_CODES)[number])).join(", ") || "—" },
                {
                  label: t("form.allowedIps"),
                  value: data.allowedIps.length ? <Mono>{data.allowedIps.join(", ")}</Mono> : data.unsignedFields.length ? <span className="text-danger">{t("sendersRequired")}</span> : t("anyIp"),
                },
                { label: t("form.website"), value: data.websiteUrl ? <a href={data.websiteUrl} target="_blank" rel="noreferrer" className="text-accent hover:underline">{data.websiteUrl}</a> : "—" },
              ]}
            />
            {session.can("partners.manage") ? <EditDialog file={data} /> : null}
          </Block>
        </div>

        <Credentials file={data} canWrite={session.can("partners.secrets")} />
        <Compliance file={data} canWrite={session.can("partners.manage")} />

        <Block title={t("rules")} actions={session.can("finance.read") ? <AdminLink href="/finance/rules" className="text-sm">{t("allRules")}</AdminLink> : null}>
          {data.rules.length ? (
            <Rows>
              {data.rules.map((rule) => (
                <Row key={rule.id} title={rule.label} meta={t("ruleShares", { user: rule.userBps / 100, reserve: rule.reserveBps / 100 })}>
                  {rule.active ? <Badge tone="success">{t("active")}</Badge> : <Badge>{t("inactive")}</Badge>}
                </Row>
              ))}
            </Rows>
          ) : (
            <p className="border-y border-line py-5 text-sm text-muted">{t("noRules")}</p>
          )}
        </Block>

        <Block title={t("syncLogs")}>
          <DataTable
            rows={data.syncLogs}
            rowKey={(row) => row.id}
            empty={<p className="border-y border-line py-5 text-sm text-muted">{t("noSync")}</p>}
            columns={[
              { key: "start", header: t("startedAt"), cell: (row) => <When value={row.startedAt} /> },
              { key: "status", header: tCommon("status"), cell: (row) => <span className={cn("text-[13px]", row.status === "FAILED" ? "text-danger" : "text-ink-2")}>{row.status}</span> },
              { key: "counts", header: t("syncCounts"), cell: (row) => <span className="tabular text-[13px] text-ink-2">{t("syncValue", { imported: row.imported, updated: row.updated, disabled: row.disabled, skipped: row.skipped })}</span> },
              { key: "error", header: t("lastError"), cell: (row) => <span className="text-[13px] text-danger">{row.error ?? ""}</span> },
            ]}
          />
        </Block>

        <div className="grid gap-12 lg:grid-cols-2">
          <Block title={t("errors")}>
            {data.errors.length ? (
              <Rows>
                {data.errors.map((event) => (
                  <Row key={event.id} title={<AdminLink href={`/webhooks/${event.id}`}>{event.lastError ?? event.status}</AdminLink>} meta={t("attempts", { count: event.attempts })}>
                    <When value={event.receivedAt} relativeTime />
                  </Row>
                ))}
              </Rows>
            ) : (
              <p className="border-y border-line py-5 text-sm text-muted">{t("noErrors")}</p>
            )}
          </Block>
          <Block title={t("settlements")}>
            {data.settlements.length ? (
              <Rows>
                {data.settlements.map((row) => (
                  <Row key={row.id} title={<Money micros={row.receivedMicros} />} meta={<>{row.reference} · {t("expected")} <Money micros={row.expectedMicros} /></>}>
                    <When value={row.receivedAt} style="day" />
                  </Row>
                ))}
              </Rows>
            ) : (
              <p className="border-y border-line py-5 text-sm text-muted">{t("noSettlements")}</p>
            )}
          </Block>
        </div>
      </div>
    </>
  );
}

function Requirement({ done, children }: { done: boolean; children: ReactNode }) {
  const Icon = done ? CircleCheck : CircleDashed;
  return (
    <li className="flex items-start gap-2">
      <Icon className={cn("mt-0.5 size-4 shrink-0", done ? "text-gain" : "text-muted")} aria-hidden="true" />
      <span>{children}</span>
    </li>
  );
}

function CopyValue({ value }: { value: string }) {
  const t = useTranslations("common");
  return (
    <span className="flex items-start gap-2">
      <Mono className="min-w-0 break-all">{value}</Mono>
      <button
        type="button"
        className="shrink-0 text-muted hover:text-ink"
        aria-label={t("copy")}
        onClick={() => void navigator.clipboard.writeText(value).then(() => toast.success(t("copied")))}
      >
        <Copy className="size-4" />
      </button>
    </span>
  );
}

function StatusDialog({ file }: { file: PartnerFile }) {
  const t = useTranslations("admin.partners");
  const options = useStatusOptions("partner", STATUSES);
  return (
    <FormDialog
      trigger={
        <Button size="sm">
          <Power />
          {t("changeStatus")}
        </Button>
      }
      title={t("changeStatus")}
      description={t("changeStatusHint")}
      schema={partnerStatusSchema}
      defaults={{ status: file.status, reason: "" }}
      onSubmit={(values) => api(`/admin/partners/${file.id}/status`, { method: "POST", body: values })}
      submitLabel={t("apply")}
      success={t("statusChanged")}
      refresh="/admin/partners"
    >
      {(form) => (
        <>
          <SelectField form={form} name="status" label={t("status")} options={options} />
          <AreaField form={form} name="reason" label={t("reason")} rows={3} />
        </>
      )}
    </FormDialog>
  );
}

function EditDialog({ file }: { file: PartnerFile }) {
  const t = useTranslations("admin.partners");
  const tCommon = useTranslations("common");
  const settings = (file.settings && typeof file.settings === "object" && !Array.isArray(file.settings) ? file.settings : {}) as Record<string, string | number | boolean>;
  return (
    <div className="mt-4">
      <FormDialog
        wide
        trigger={
          <Button size="sm" variant="secondary">
            {tCommon("edit")}
          </Button>
        }
        title={t("editTitle")}
        schema={partnerUpdateSchema}
        defaults={{
          name: file.name,
          description: file.description ?? "",
          logoUrl: file.logoUrl ?? "",
          websiteUrl: file.websiteUrl ?? "",
          syncIntervalMinutes: file.syncIntervalMinutes,
          holdDays: file.holdDays,
          allCountries: file.allCountries,
          countries: file.countries.filter((row) => row.enabled).map((row) => row.country),
          categories: file.categories.filter((row) => row.enabled).map((row) => row.categoryCode as (typeof CATEGORY_CODES)[number]),
          allowedIps: file.allowedIps,
          settings,
        }}
        onSubmit={(values) => api(`/admin/partners/${file.id}`, { method: "PATCH", body: values })}
        submitLabel={tCommon("save")}
        success={t("saved")}
        refresh="/admin/partners"
      >
        {(form) => <PartnerFields form={form} adapter={file.adapterInfo} />}
      </FormDialog>
    </div>
  );
}

/**
 * Clés d'accès : elles entrent et ne ressortent jamais. L'écran dit seulement
 * si chacune est renseignée ; une saisie remplace la valeur précédente.
 */
function Credentials({ file, canWrite }: { file: PartnerFile; canWrite: boolean }) {
  const t = useTranslations("admin.partners.credentials");
  const locale = useLocale();
  const errorText = useAdminErrorText();
  const tCommon = useTranslations("common");
  const [values, setValues] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  // Les champs de saisie n'apparaissent qu'à la demande : l'écran montre d'abord l'état des clés.
  const [open, setOpen] = useState(false);
  const specs: FieldSpec[] = file.adapterInfo.credentials;
  const close = () => {
    setValues({});
    setOpen(false);
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    const credentials = Object.fromEntries(Object.entries(values).filter(([, value]) => value.trim()));
    if (!Object.keys(credentials).length) return;
    setPending(true);
    try {
      await api(`/admin/partners/${file.id}/credentials`, { method: "PUT", body: { credentials } });
      toast.success(t("saved"));
      close();
      invalidate("/admin/partners");
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setPending(false);
    }
  };
  if (!specs.length) return null;
  return (
    <Block
      title={t("title")}
      description={t("hint")}
      actions={
        canWrite && !open ? (
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            <KeyRound />
            {t("edit")}
          </Button>
        ) : null
      }
    >
      <form onSubmit={(event) => void save(event)} className="flex flex-col gap-4">
        <ul className="border-t border-line">
          {specs.map((spec) => {
            const stored = file.credentials.find((item) => item.key === spec.key);
            const label = locale === "fr" ? spec.labelFr : spec.labelEn;
            return (
              <li key={spec.key} className="grid gap-2 border-b border-line py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] sm:items-center sm:gap-6">
                <div className="min-w-0">
                  <p className="text-sm text-ink">
                    {label}
                    {spec.required ? null : <span className="ml-2 text-xs text-muted">{t("optional")}</span>}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-[13px]">
                    {stored ? (
                      <>
                        <CircleCheck className="size-3.5 text-gain" aria-hidden="true" />
                        <span className="text-ink-2">{t("set", { date: new Date(stored.updatedAt).toLocaleDateString(locale) })}</span>
                      </>
                    ) : (
                      <>
                        <CircleDashed className="size-3.5 text-muted" aria-hidden="true" />
                        <span className="text-muted">{t("notSet")}</span>
                      </>
                    )}
                  </p>
                </div>
                {canWrite && open ? (
                  <Input
                    className="animate-fade"
                    type={spec.secret ? "password" : "text"}
                    autoComplete="off"
                    aria-label={label}
                    placeholder={stored ? t("replace") : t("enter")}
                    value={values[spec.key] ?? ""}
                    onChange={(event) => setValues((current) => ({ ...current, [spec.key]: event.target.value }))}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
        {canWrite && open ? (
          <div className="animate-fade flex gap-2">
            <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={close}>
              {tCommon("cancel")}
            </Button>
            <Button type="submit" size="sm" pending={pending} disabled={!Object.values(values).some((value) => value.trim())}>
              {t("save")}
            </Button>
          </div>
        ) : null}
      </form>
    </Block>
  );
}

type ComplianceState = Record<string, { confirmed: boolean; note: string; by?: string; at?: string }>;

/**
 * Liste de conformité du CDC 25, point par point. Chaque confirmation est
 * signée par la personne qui la donne ; l'activation reste refusée tant
 * qu'un point manque.
 */
function Compliance({ file, canWrite }: { file: PartnerFile; canWrite: boolean }) {
  const t = useTranslations("admin.partners.complianceList");
  const locale = useLocale();
  const errorText = useAdminErrorText();
  const stored = (file.compliance && typeof file.compliance === "object" && !Array.isArray(file.compliance) ? file.compliance : {}) as ComplianceState;
  const [draft, setDraft] = useState<ComplianceState>({});
  const [pending, setPending] = useState(false);
  const [notes, setNotes] = useState<string[]>([]);
  const value = (item: string) => draft[item] ?? stored[item] ?? { confirmed: false, note: "" };
  const done = COMPLIANCE_ITEMS.filter((item) => value(item).confirmed).length;
  const save = async () => {
    setPending(true);
    try {
      const items = Object.fromEntries(Object.entries(draft).map(([key, entry]) => [key, { confirmed: entry.confirmed, note: entry.note }]));
      const result = await api<{ complete: boolean }>(`/admin/partners/${file.id}/compliance`, { method: "PUT", body: { items } });
      toast.success(result.complete ? t("complete") : t("saved"));
      setDraft({});
      setNotes([]);
      invalidate("/admin/partners");
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setPending(false);
    }
  };
  return (
    <Block
      title={t("title")}
      description={file.complianceConfirmedAt ? t("confirmedOn", { date: new Date(file.complianceConfirmedAt).toLocaleDateString(locale) }) : t("progress", { done, total: COMPLIANCE_ITEMS.length })}
      actions={
        canWrite ? (
          <Button size="sm" variant="secondary" pending={pending} disabled={!Object.keys(draft).length} onClick={() => void save()}>
            <Save />
            {t("save")}
          </Button>
        ) : null
      }
    >
      <ol className="border-t border-line">
        {COMPLIANCE_ITEMS.map((item, index) => {
          const entry = value(item);
          return (
            <li key={item} className="grid gap-2 border-b border-line py-3.5 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] sm:gap-6">
              <label className="flex items-start gap-3 text-sm">
                <span className="tabular w-5 shrink-0 pt-px text-xs text-muted">{index + 1}</span>
                <Checkbox
                  className="mt-0.5"
                  disabled={!canWrite}
                  checked={entry.confirmed}
                  onChange={(event) => setDraft((current) => ({ ...current, [item]: { ...entry, confirmed: event.target.checked } }))}
                />
                <span>
                  <span className="text-ink">{t(`items.${item}.label`)}</span>
                  <span className="mt-0.5 block text-[13px] text-muted">{t(`items.${item}.help`)}</span>
                  {stored[item]?.at && !draft[item] ? <span className="mt-0.5 block text-xs text-muted">{t("signed", { date: new Date(stored[item].at).toLocaleDateString(locale) })}</span> : null}
                </span>
              </label>
              {notes.includes(item) ? (
                <Field label={<span className="sr-only">{t("note")}</span>} className="animate-fade">
                  {(props) => (
                    <Textarea
                      rows={2}
                      className="min-h-0"
                      placeholder={t("note")}
                      value={entry.note}
                      onChange={(event) => setDraft((current) => ({ ...current, [item]: { ...entry, note: event.target.value } }))}
                      {...props}
                    />
                  )}
                </Field>
              ) : (
                <div className="flex items-start justify-between gap-3 text-[13px]">
                  <p className="min-w-0 whitespace-pre-line text-ink-2">{entry.note}</p>
                  {canWrite ? (
                    <Button type="button" variant="link" size="sm" className="shrink-0" onClick={() => setNotes((current) => [...current, item])}>
                      {entry.note ? t("editNote") : t("addNote")}
                    </Button>
                  ) : null}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </Block>
  );
}

