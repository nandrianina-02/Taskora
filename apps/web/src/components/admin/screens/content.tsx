"use client";

import { Badge, Button, Dialog, DialogContent, DialogTrigger, cn } from "@taskora/ui";
import { CONTENT_SLUGS, type ContentSlug } from "@taskora/shared";
import { contentPageSchema, faqSchema, incidentSchema } from "@taskora/validation";
import { Check, CircleAlert, FileText, MessageSquareQuote, Pencil, Plus, Trash2, Undo2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import type { UseFormReturn } from "react-hook-form";
import type { z } from "zod";
import { ConfirmAction } from "@/components/app/confirm";
import { DataTable, Empty, ErrorState, RowsSkeleton } from "@/components/app/data";
import { Block, Details, PageHeader } from "@/components/app/page";
import { routing } from "@/i18n/routing";
import { api } from "@/lib/api";
import { countryLabel } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { renderMarkdown } from "@/lib/markdown";
import { useSearch } from "@/lib/search";
import { FormDialog, useAdminAction } from "../form-dialog";
import { AdminLink, AreaField, CheckField, ChoiceFilter, Filters, FormGrid, Mono, SelectField, SubNav, TextField, When } from "../kit";
import type { FaqItems, Incidents, PageVersions, Testimonials } from "../types";

function ContentFrame({ title, description, actions, children }: { title: string; description: string; actions?: ReactNode; children: ReactNode }) {
  const t = useTranslations("admin.content.tabs");
  return (
    <>
      <PageHeader title={title} description={description} actions={actions} />
      <SubNav
        items={[
          { href: "/content", label: t("pages"), exact: true },
          { href: "/content/faq", label: t("faq") },
          { href: "/content/incidents", label: t("incidents") },
          { href: "/content/testimonials", label: t("testimonials") },
        ]}
      />
      {children}
    </>
  );
}

/* --- Pages légales versionnées (CDC 21.3) ---------------------------------- */

/**
 * Une page publiée n'est jamais réécrite : publier crée une version, et les
 * précédentes restent lisibles, car un membre a accepté un texte précis
 * à son inscription (CDC 4.1, 21.3).
 */
export function PagesScreen() {
  const t = useTranslations("admin.content.pages");
  const tTitle = useTranslations("site.legal.titles");
  const { get } = useSearch();
  const requested = get("slug", "terms");
  const slug: ContentSlug = (CONTENT_SLUGS as readonly string[]).includes(requested) ? (requested as ContentSlug) : "terms";
  const { data, error, reload } = useApi<PageVersions>(`/admin/content/pages/${slug}`);
  return (
    <ContentFrame title={t("title")} description={t("description")}>
      <div className="grid gap-10 lg:grid-cols-[14rem_1fr]">
        <nav aria-label={t("documents")}>
          <ul className="border-t border-line">
            {CONTENT_SLUGS.map((item) => (
              <li key={item}>
                <AdminLink
                  href={`/content?slug=${item}`}
                  aria-current={item === slug ? "page" : undefined}
                  className={cn("flex items-center gap-2.5 border-b border-line py-2.5 text-sm transition-colors", item === slug ? "font-medium text-ink" : "text-ink-2 hover:text-ink")}
                >
                  <FileText className={cn("size-4", item === slug ? "text-accent" : "text-muted")} aria-hidden="true" />
                  {tTitle(item)}
                </AdminLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex min-w-0 flex-col gap-12">
          {error && !data ? <ErrorState error={error} onRetry={reload} /> : null}
          {!data && !error ? <RowsSkeleton rows={6} /> : null}
          {data
            ? routing.locales.map((locale) => {
                const versions = data.filter((version) => version.locale === locale).sort((a, b) => b.version - a.version);
                const current = versions.find((version) => version.current) ?? versions[0];
                return (
                  <Block key={`${slug}-${locale}`} title={t(`locales.${locale}`)} actions={<PublishDialog slug={slug} locale={locale} current={current} />} className="animate-rise">
                    {current ? (
                      <Details
                        rows={[
                          { label: t("version"), value: <span className="tabular">{current.version}</span> },
                          { label: t("pageTitle"), value: current.title },
                          { label: t("summary"), value: current.summary },
                          { label: t("publishedAt"), value: <When value={current.publishedAt} /> },
                        ]}
                      />
                    ) : (
                      <p className="border-y border-line py-4 text-sm text-muted">{t("none")}</p>
                    )}
                    {versions.length ? (
                      <ul className="mt-6 border-t border-line">
                        {versions.map((version) => (
                          <li key={version.id} className="flex items-center justify-between gap-6 border-b border-line py-2.5">
                            <span className="min-w-0 text-sm">
                              <span className="text-ink">{t("versionNumber", { version: version.version })}</span>
                              <span className="text-muted"> · <When value={version.publishedAt} /></span>
                              {version.current ? <Badge tone="success" className="ml-2">{t("current")}</Badge> : null}
                            </span>
                            <VersionDialog version={version} />
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </Block>
                );
              })
            : null}
        </div>
      </div>
    </ContentFrame>
  );
}

function VersionDialog({ version }: { version: PageVersions[number] }) {
  const t = useTranslations("admin.content.pages");
  const tCommon = useTranslations("common");
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost">
          {t("read")}
        </Button>
      </DialogTrigger>
      <DialogContent wide title={version.title} description={t("versionNumber", { version: version.version })} closeLabel={tCommon("close")}>
        <p className="text-sm text-ink-2">{version.summary}</p>
        {/* Même rendu que le site public, qui retire le HTML brut : l'aperçu montre ce que lit le membre. */}
        <div className="prose-taskora max-h-[60vh] overflow-auto border-t border-line pt-4" dangerouslySetInnerHTML={{ __html: renderMarkdown(version.body) }} />
      </DialogContent>
    </Dialog>
  );
}

function PublishDialog({ slug, locale, current }: { slug: ContentSlug; locale: string; current?: PageVersions[number] }) {
  const t = useTranslations("admin.content.pages");
  return (
    <FormDialog
      wide
      trigger={
        <Button size="sm" variant="secondary">
          <Pencil />
          {t("publish")}
        </Button>
      }
      title={t("publishTitle", { locale: t(`locales.${locale as "fr" | "en"}`) })}
      description={t("publishHint")}
      schema={contentPageSchema}
      defaults={{ title: current?.title ?? "", summary: current?.summary ?? "", body: current?.body ?? "" }}
      onSubmit={(values) => api(`/admin/content/pages/${slug}/${locale}`, { method: "POST", body: values })}
      submitLabel={t("publishSubmit")}
      success={t("published")}
      refresh={`/admin/content/pages/${slug}`}
    >
      {(form) => (
        <>
          <TextField form={form} name="title" label={t("pageTitle")} />
          <AreaField form={form} name="summary" label={t("summary")} hint={t("summaryHint")} rows={2} />
          <AreaField form={form} name="body" label={t("body")} hint={t("bodyHint")} rows={16} />
        </>
      )}
    </FormDialog>
  );
}

/* --- FAQ (CDC 15.2) -------------------------------------------------------- */

const FAQ_TOPICS = ["account", "missions", "rewards", "withdrawals", "security", "referral", "privacy", "general"] as const;

function useTopicLabel() {
  const t = useTranslations("site.faqPage.topics");
  return (topic: string) => ((FAQ_TOPICS as readonly string[]).includes(topic) ? t(topic as (typeof FAQ_TOPICS)[number]) : topic);
}

export function FaqScreen() {
  const t = useTranslations("admin.content.faq");
  const locale = useLocale();
  const topic = useTopicLabel();
  const { attempt } = useAdminAction();
  const { data, error, loading, reload } = useApi<FaqItems>("/admin/content/faq");
  return (
    <ContentFrame title={t("title")} description={t("description")} actions={<FaqDialog />}>
      <DataTable
        rows={data}
        loading={loading}
        error={error}
        onRetry={reload}
        rowKey={(row) => row.id}
        empty={<Empty icon={<CircleAlert />} title={t("empty")} />}
        columns={[
          {
            key: "question",
            header: t("question"),
            cell: (row) => (
              <span className="flex max-w-xl flex-col">
                <span className="text-ink">{locale === "fr" ? row.questionFr : row.questionEn}</span>
                <span className="text-xs text-muted">{topic(row.topic)}</span>
              </span>
            ),
          },
          { key: "order", header: t("order"), align: "right", cell: (row) => <span className="tabular">{row.sortOrder}</span> },
          {
            key: "state",
            header: t("state"),
            cell: (row) => (
              <span className="flex flex-wrap gap-1.5">
                {row.published ? <Badge tone="success">{t("published")}</Badge> : <Badge>{t("hidden")}</Badge>}
                {row.featured ? <Badge tone="info">{t("featured")}</Badge> : null}
              </span>
            ),
          },
          { key: "date", header: t("updatedAt"), cell: (row) => <When value={row.updatedAt} /> },
          {
            key: "actions",
            header: <span className="sr-only">{t("actions")}</span>,
            align: "right",
            cell: (row) => (
              <span className="flex justify-end gap-1">
                <FaqDialog item={row} />
                <ConfirmAction
                  trigger={
                    <Button size="sm" variant="ghost" aria-label={t("remove")}>
                      <Trash2 />
                    </Button>
                  }
                  title={t("removeTitle")}
                  description={t("removeHint")}
                  confirmLabel={t("remove")}
                  danger
                  onConfirm={() => attempt(() => api(`/admin/content/faq/${row.id}`, { method: "DELETE" }), { success: t("removed"), refresh: "/admin/content/faq" })}
                />
              </span>
            ),
          },
        ]}
      />
    </ContentFrame>
  );
}

type FaqForm = UseFormReturn<z.input<typeof faqSchema>, unknown, z.output<typeof faqSchema>>;

function FaqDialog({ item }: { item?: FaqItems[number] }) {
  const t = useTranslations("admin.content.faq");
  return (
    <FormDialog
      wide
      trigger={
        item ? (
          <Button size="sm" variant="ghost">
            {t("edit")}
          </Button>
        ) : (
          <Button>
            <Plus />
            {t("create")}
          </Button>
        )
      }
      title={item ? t("editTitle") : t("create")}
      description={t("dialogHint")}
      schema={faqSchema}
      defaults={{
        topic: item?.topic ?? "general",
        questionFr: item?.questionFr ?? "",
        questionEn: item?.questionEn ?? "",
        answerFr: item?.answerFr ?? "",
        answerEn: item?.answerEn ?? "",
        published: item?.published ?? true,
        featured: item?.featured ?? false,
        sortOrder: item?.sortOrder ?? 0,
      }}
      onSubmit={(values) => api(item ? `/admin/content/faq/${item.id}` : "/admin/content/faq", { method: item ? "PUT" : "POST", body: values })}
      submitLabel={t("save")}
      success={t("saved")}
      refresh="/admin/content/faq"
    >
      {(form) => <FaqFields form={form} />}
    </FormDialog>
  );
}

function FaqFields({ form }: { form: FaqForm }) {
  const t = useTranslations("admin.content.faq");
  const topic = useTopicLabel();
  return (
    <>
      <FormGrid>
        <SelectField form={form} name="topic" label={t("topic")} options={FAQ_TOPICS.map((value) => ({ value, label: topic(value) }))} />
        <TextField form={form} name="sortOrder" label={t("order")} type="number" hint={t("orderHint")} />
      </FormGrid>
      <FormGrid>
        <TextField form={form} name="questionFr" label={t("questionFr")} />
        <TextField form={form} name="questionEn" label={t("questionEn")} />
        <AreaField form={form} name="answerFr" label={t("answerFr")} rows={6} />
        <AreaField form={form} name="answerEn" label={t("answerEn")} rows={6} />
      </FormGrid>
      <CheckField form={form} name="published" label={t("publishedField")} />
      <CheckField form={form} name="featured" label={t("featuredField")} hint={t("featuredHint")} />
    </>
  );
}

/* --- Incidents de la page de statut ---------------------------------------- */

const COMPONENTS = ["web", "api", "missions", "rewards", "withdrawals", "notifications"] as const;
const SEVERITIES = ["MAINTENANCE", "DEGRADED", "OUTAGE"] as const;
const SEVERITY_TONE = { MAINTENANCE: "neutral", DEGRADED: "warning", OUTAGE: "danger" } as const;

export function IncidentsScreen() {
  const t = useTranslations("admin.content.incidents");
  const tComponent = useTranslations("site.statusPage.components");
  const tState = useTranslations("site.statusPage.states");
  const locale = useLocale();
  const { data, error, loading, reload } = useApi<Incidents>("/admin/content/incidents");
  return (
    <ContentFrame title={t("title")} description={t("description")} actions={<IncidentDialog />}>
      <DataTable
        rows={data}
        loading={loading}
        error={error}
        onRetry={reload}
        rowKey={(row) => row.id}
        empty={<Empty icon={<Check />} title={t("empty")} />}
        columns={[
          {
            key: "title",
            header: t("incident"),
            cell: (row) => (
              <span className="flex max-w-lg flex-col">
                <span className="text-ink">{locale === "fr" ? row.titleFr : row.titleEn}</span>
                <span className="text-xs text-muted">{(COMPONENTS as readonly string[]).includes(row.component) ? tComponent(row.component as (typeof COMPONENTS)[number]) : row.component}</span>
              </span>
            ),
          },
          {
            key: "severity",
            header: t("severity"),
            cell: (row) => {
              const severity = (SEVERITIES as readonly string[]).includes(row.severity) ? (row.severity as (typeof SEVERITIES)[number]) : null;
              return severity ? <Badge tone={SEVERITY_TONE[severity]}>{tState(severity)}</Badge> : <Mono>{row.severity}</Mono>;
            },
          },
          { key: "start", header: t("startedAt"), cell: (row) => <When value={row.startedAt} /> },
          { key: "end", header: t("resolvedAt"), cell: (row) => (row.resolvedAt ? <When value={row.resolvedAt} /> : <span className="text-[13px] font-medium text-ink">{t("ongoing")}</span>) },
          { key: "edit", header: <span className="sr-only">{t("edit")}</span>, align: "right", cell: (row) => <IncidentDialog incident={row} /> },
        ]}
      />
    </ContentFrame>
  );
}

function IncidentDialog({ incident }: { incident?: Incidents[number] }) {
  const t = useTranslations("admin.content.incidents");
  const tComponent = useTranslations("site.statusPage.components");
  const tState = useTranslations("site.statusPage.states");
  return (
    <FormDialog
      wide
      trigger={
        incident ? (
          <Button size="sm" variant="ghost">
            {t("edit")}
          </Button>
        ) : (
          <Button>
            <Plus />
            {t("create")}
          </Button>
        )
      }
      title={incident ? t("editTitle") : t("create")}
      description={t("dialogHint")}
      schema={incidentSchema}
      defaults={{
        component: (incident?.component as (typeof COMPONENTS)[number] | undefined) ?? "web",
        severity: (incident?.severity as (typeof SEVERITIES)[number] | undefined) ?? "DEGRADED",
        titleFr: incident?.titleFr ?? "",
        titleEn: incident?.titleEn ?? "",
        bodyFr: incident?.bodyFr ?? "",
        bodyEn: incident?.bodyEn ?? "",
        resolved: Boolean(incident?.resolvedAt),
      }}
      onSubmit={(values) => api(incident ? `/admin/content/incidents/${incident.id}` : "/admin/content/incidents", { method: incident ? "PUT" : "POST", body: values })}
      submitLabel={t("save")}
      success={t("saved")}
      refresh="/admin/content/incidents"
    >
      {(form) => (
        <>
          <FormGrid>
            <SelectField form={form} name="component" label={t("component")} options={COMPONENTS.map((value) => ({ value, label: tComponent(value) }))} />
            <SelectField form={form} name="severity" label={t("severity")} options={SEVERITIES.map((value) => ({ value, label: tState(value) }))} />
            <TextField form={form} name="titleFr" label={t("titleFr")} />
            <TextField form={form} name="titleEn" label={t("titleEn")} />
            <AreaField form={form} name="bodyFr" label={t("bodyFr")} rows={4} />
            <AreaField form={form} name="bodyEn" label={t("bodyEn")} rows={4} />
          </FormGrid>
          <CheckField form={form} name="resolved" label={t("resolvedField")} hint={t("resolvedHint")} />
        </>
      )}
    </FormDialog>
  );
}

/* --- Témoignages (CDC 15.1) : rien n'est publié sans relecture ------------- */

export function TestimonialsScreen() {
  const t = useTranslations("admin.content.testimonials");
  const locale = useLocale();
  const { get } = useSearch();
  const { attempt } = useAdminAction();
  const approved = get("approved");
  const path = `/admin/content/testimonials${approved === "true" || approved === "false" ? `?approved=${approved}` : ""}`;
  const { data, error, reload, stale } = useApi<Testimonials>(path, { keep: true });
  const moderate = (id: string, value: boolean) =>
    attempt(() => api(`/admin/content/testimonials/${id}`, { method: "POST", body: { approved: value } }), { success: value ? t("approvedDone") : t("withdrawn"), refresh: "/admin/content/testimonials" });
  return (
    <ContentFrame title={t("title")} description={t("description")}>
      <Filters>
        <ChoiceFilter
          label={t("state")}
          name="approved"
          options={[
            { value: "false", label: t("pending") },
            { value: "true", label: t("approved") },
          ]}
        />
      </Filters>
      {error && !data ? <ErrorState error={error} onRetry={reload} /> : null}
      {!data && !error ? <RowsSkeleton rows={4} /> : null}
      {data && !data.length ? <Empty icon={<MessageSquareQuote />} title={t("empty")} /> : null}
      {data?.length ? (
        <ul className={cn("animate-fade border-t border-line", stale && "opacity-50 transition-opacity")}>
          {data.map((item) => (
            <li key={item.id} className="flex flex-col gap-3 border-b border-line py-4 sm:flex-row sm:items-start sm:justify-between sm:gap-8">
              <div className="min-w-0 max-w-2xl">
                <p className="text-sm text-ink">{item.body}</p>
                <p className="mt-1.5 text-[13px] text-muted">
                  {item.displayName} · {countryLabel(item.country, locale)} · <When value={item.createdAt} style="day" />
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {item.approved ? <Badge tone="success">{t("approved")}</Badge> : <Badge tone="warning">{t("pending")}</Badge>}
                {item.approved ? (
                  <Button size="sm" variant="ghost" onClick={() => void moderate(item.id, false)}>
                    <Undo2 />
                    {t("withdraw")}
                  </Button>
                ) : (
                  <Button size="sm" variant="secondary" onClick={() => void moderate(item.id, true)}>
                    <Check />
                    {t("approve")}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </ContentFrame>
  );
}
