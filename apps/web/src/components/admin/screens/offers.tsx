"use client";

import { Badge, Button, Checkbox, Input, Notice, Select, cn, stagger } from "@taskora/ui";
import { CATEGORY_CODES } from "@taskora/shared";
import { manualTaskSchema, offerUpdateSchema, submissionReviewSchema } from "@taskora/validation";
import { ArrowDown, ArrowUp, Check, ClipboardCheck, ClipboardList, FileText, LayoutGrid, Pause, Play, Plus, Star, Trash2, X } from "lucide-react";
import NextLink from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useFieldArray, useWatch, type UseFormReturn } from "react-hook-form";
import type { z } from "zod";
import { ConfirmAction } from "@/components/app/confirm";
import { DataTable, Empty, ErrorState, Money, Pagination, RowsSkeleton, Status } from "@/components/app/data";
import { Block, Details, PageHeader } from "@/components/app/page";
import { api } from "@/lib/api";
import { countryLabel, number } from "@/lib/format";
import { useFieldError, useZodForm } from "@/lib/forms";
import { useApi } from "@/lib/hooks";
import { useSearch } from "@/lib/search";
import { useSession } from "@/lib/session";
import { FormDialog, useAdminAction, useSubmit } from "../form-dialog";
import { AreaField, BackLink, CheckField, ChoiceFilter, DateTimeField, Filters, FormGrid, ListField, Person, SearchFilter, SelectField, TextField, When, microsToInput, useAdminHref, useList, useStatusOptions } from "../kit";
import type { OfferRow, Partners, SubmissionRow, TaskFile, TaskRow } from "../types";

const OFFER_STATUSES = ["DRAFT", "ACTIVE", "PAUSED", "EXPIRED", "UNAVAILABLE"] as const;

export function usePartnerOptions() {
  const { data } = useApi<Partners>("/admin/partners");
  return (data ?? []).map((partner) => ({ value: partner.id, label: partner.name }));
}

function useCategoryOptions() {
  const t = useTranslations("categories");
  return CATEGORY_CODES.map((code) => ({ value: code, label: t(code) }));
}

/* --- Missions (CDC 6, 16.4) ----------------------------------------------- */

export function OffersScreen() {
  const t = useTranslations("admin.offers");
  const tCategory = useTranslations("categories");
  const locale = useLocale();
  const session = useSession();
  const list = useList<OfferRow>("/admin/offers", ["q", "status", "partnerId", "category"]);
  const partners = usePartnerOptions();
  const categories = useCategoryOptions();
  const { attempt } = useAdminAction();
  const patch = (row: OfferRow, body: z.input<typeof offerUpdateSchema>, success: string) => attempt(() => api(`/admin/offers/${row.id}`, { method: "PATCH", body }), { success, refresh: "/admin/offers" });
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Filters>
        <SearchFilter label={t("search")} />
        <ChoiceFilter label={t("status")} name="status" options={useStatusOptions("offer", OFFER_STATUSES)} />
        <ChoiceFilter label={t("partner")} name="partnerId" options={partners} />
        <ChoiceFilter label={t("category")} name="category" options={categories} />
      </Filters>
      <DataTable
        rows={list.rows}
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        className={list.stale ? "opacity-50 transition-opacity" : undefined}
        rowKey={(row) => row.id}
        pagination={list.pagination}
        empty={<Empty icon={<LayoutGrid />} title={t("empty")} />}
        columns={[
          {
            key: "title",
            header: t("mission"),
            cell: (row) => (
              <span className="flex min-w-0 max-w-md flex-col">
                <span className="flex items-center gap-1.5 font-medium text-ink">
                  {row.featured ? <Star className="size-3.5 shrink-0 fill-current text-ink-2" aria-label={t("featured")} /> : null}
                  <span className="truncate">{row.title}</span>
                </span>
                <span className="truncate text-xs text-muted">
                  {row.partner.name} · {tCategory(row.categoryCode as (typeof CATEGORY_CODES)[number])}
                  {row.manualTask ? ` · ${t("internalTask")}` : ""}
                </span>
              </span>
            ),
          },
          { key: "status", header: t("status"), cell: (row) => <Status kind="offer" value={row.status} /> },
          { key: "countries", header: t("countries"), cell: (row) => <span className="text-[13px] text-ink-2">{row.countries.includes("*") || !row.countries.length ? t("allCountries") : row.countries.slice(0, 4).join(", ") + (row.countries.length > 4 ? ` +${row.countries.length - 4}` : "")}</span> },
          { key: "funnel", header: t("funnel"), align: "right", cell: (row) => <span className="tabular text-[13px] text-ink-2">{number(row.impressions, locale)} / {number(row.starts, locale)} / {number(row.completions, locale)}</span> },
          { key: "payout", header: t("payout"), align: "right", cell: (row) => <Money micros={row.payoutMicros} className="text-muted" /> },
          { key: "reward", header: t("reward"), align: "right", cell: (row) => <Money micros={row.rewardMicros} /> },
          {
            key: "actions",
            header: <span className="sr-only">{t("actions")}</span>,
            align: "right",
            cell: (row) =>
              session.can("offers.manage") ? (
                <span className="flex justify-end gap-1">
                  {row.status === "ACTIVE" ? (
                    <Button size="icon" variant="ghost" aria-label={t("pause")} title={t("pause")} onClick={() => void patch(row, { status: "PAUSED" }, t("paused"))}>
                      <Pause />
                    </Button>
                  ) : row.status === "PAUSED" ? (
                    <Button size="icon" variant="ghost" aria-label={t("activate")} title={t("activate")} onClick={() => void patch(row, { status: "ACTIVE" }, t("activated"))}>
                      <Play />
                    </Button>
                  ) : null}
                  <Button size="icon" variant="ghost" aria-label={row.featured ? t("unfeature") : t("feature")} title={row.featured ? t("unfeature") : t("feature")} aria-pressed={row.featured} onClick={() => void patch(row, { featured: !row.featured }, t("saved"))}>
                    <Star className={row.featured ? "fill-current" : undefined} />
                  </Button>
                  <FormDialog
                    trigger={
                      <Button size="sm" variant="ghost">
                        {t("category")}
                      </Button>
                    }
                    title={t("changeCategory")}
                    description={row.title}
                    schema={offerUpdateSchema}
                    defaults={{ categoryCode: row.categoryCode as (typeof CATEGORY_CODES)[number] }}
                    onSubmit={(values) => api(`/admin/offers/${row.id}`, { method: "PATCH", body: values })}
                    submitLabel={t("apply")}
                    success={t("saved")}
                    refresh="/admin/offers"
                  >
                    {(form) => <SelectField form={form} name="categoryCode" label={t("category")} options={categories} />}
                  </FormDialog>
                </span>
              ) : null,
          },
        ]}
      />
      <p className="mt-3 text-xs text-muted">{t("funnelHint")}</p>
    </>
  );
}

/* --- Micro-tâches internes (CDC 6.5) -------------------------------------- */

export function TasksScreen() {
  const t = useTranslations("admin.tasks");
  const router = useRouter();
  const to = useAdminHref();
  const session = useSession();
  const list = useList<TaskRow>("/admin/tasks", []);
  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          session.can("tasks.manage") ? (
            <Button asChild>
              <NextLink href={to("/tasks/new")}>
                <Plus />
                {t("create")}
              </NextLink>
            </Button>
          ) : null
        }
      />
      <DataTable
        rows={list.rows}
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        className={list.stale ? "opacity-50 transition-opacity" : undefined}
        rowKey={(row) => row.id}
        onRowClick={(row) => router.push(to(`/tasks/${row.id}`))}
        pagination={list.pagination}
        empty={<Empty icon={<ClipboardList />} title={t("empty")} />}
        columns={[
          { key: "title", header: t("task"), cell: (row) => <span className="font-medium text-ink">{row.offer.title}</span> },
          { key: "status", header: t("status"), cell: (row) => <Status kind="offer" value={row.offer.status} /> },
          { key: "validation", header: t("validation"), cell: (row) => <span className="text-[13px] text-ink-2">{t(`validations.${row.validation}`)}</span> },
          { key: "places", header: t("places"), align: "right", cell: (row) => <span className="tabular">{row.placesTaken} / {row.maxPlaces}</span> },
          {
            key: "waiting",
            header: t("waiting"),
            align: "right",
            cell: (row) =>
              row.waiting ? (
                <NextLink href={to(`/submissions?status=SUBMITTED&taskId=${row.id}`)} onClick={(event) => event.stopPropagation()} className="tabular font-medium text-accent hover:underline">
                  {row.waiting}
                </NextLink>
              ) : (
                <span className="tabular text-muted">0</span>
              ),
          },
          { key: "reward", header: t("reward"), align: "right", cell: (row) => <Money micros={row.offer.rewardMicros} /> },
          { key: "expires", header: t("expires"), cell: (row) => <When value={row.offer.expiresAt} style="day" /> },
        ]}
      />
    </>
  );
}

type TaskForm = UseFormReturn<z.input<typeof manualTaskSchema>, unknown, z.output<typeof manualTaskSchema>>;

function inThirtyDays(): string {
  const at = new Date();
  at.setDate(at.getDate() + 30);
  at.setHours(23, 59, 0, 0);
  return at.toISOString();
}

export function TaskNewScreen() {
  const t = useTranslations("admin.tasks");
  return (
    <>
      <PageHeader back={<BackLink href="/tasks">{t("title")}</BackLink>} title={t("create")} description={t("createHint")} />
      <TaskEditor />
    </>
  );
}

export function TaskScreen({ id }: { id: string }) {
  const t = useTranslations("admin.tasks");
  const to = useAdminHref();
  const session = useSession();
  const { attempt } = useAdminAction();
  const { data, error, reload } = useApi<TaskFile>(`/admin/tasks/${id}`);
  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <RowsSkeleton rows={8} />;
  const status = data.offer.status;
  return (
    <>
      <PageHeader
        back={<BackLink href="/tasks">{t("title")}</BackLink>}
        title={
          <span className="flex flex-wrap items-center gap-3">
            {data.offer.title}
            <Status kind="offer" value={status} />
          </span>
        }
        description={t("placesValue", { taken: data.placesTaken, max: data.maxPlaces })}
        actions={
          <>
            {session.can("submissions.review") ? (
              <Button asChild size="sm" variant="secondary">
                <NextLink href={to(`/submissions?taskId=${data.id}`)}>
                  <ClipboardCheck />
                  {t("submissions")}
                </NextLink>
              </Button>
            ) : null}
            {session.can("tasks.manage") && (status === "ACTIVE" || status === "PAUSED") ? (
              <ConfirmAction
                trigger={
                  <Button size="sm" variant="secondary">
                    {status === "ACTIVE" ? <Pause /> : <Play />}
                    {status === "ACTIVE" ? t("pause") : t("resume")}
                  </Button>
                }
                title={status === "ACTIVE" ? t("pauseTitle") : t("resumeTitle")}
                confirmLabel={status === "ACTIVE" ? t("pause") : t("resume")}
                onConfirm={() => attempt(() => api(`/admin/tasks/${data.id}/status`, { method: "POST", body: { status: status === "ACTIVE" ? "PAUSED" : "ACTIVE" } }), { success: t("statusSaved"), refresh: "/admin/tasks" })}
              />
            ) : null}
          </>
        }
      />
      {session.can("tasks.manage") ? <TaskEditor file={data} /> : <TaskSummary file={data} />}
    </>
  );
}

function TaskSummary({ file }: { file: TaskFile }) {
  const t = useTranslations("admin.tasks");
  return (
    <Details
      rows={[
        { label: t("reward"), value: <Money micros={file.offer.rewardMicros} /> },
        { label: t("validation"), value: t(`validations.${file.validation}`) },
        { label: t("reviewHours"), value: file.reviewHours },
        { label: t("expires"), value: <When value={file.offer.expiresAt} style="long" /> },
        { label: t("instructions"), value: <span className="whitespace-pre-line">{file.instructions}</span> },
      ]}
    />
  );
}

interface Translations {
  fr?: { title?: string; description?: string; instructions?: string };
  en?: { title?: string; description?: string; instructions?: string };
}

/**
 * Création et modification d'une micro-tâche : textes dans les deux langues,
 * constructeur de champs, réponses attendues pour la validation automatique.
 * Le schéma partagé refuse les identifiants de champ en double et une
 * validation automatique sans réponse attendue.
 */
function TaskEditor({ file }: { file?: TaskFile }) {
  const t = useTranslations("admin.tasks");
  const router = useRouter();
  const to = useAdminHref();
  const translations = (file?.offer.translations ?? {}) as Translations;
  const form = useZodForm(manualTaskSchema, {
    titleFr: translations.fr?.title ?? file?.offer.title ?? "",
    titleEn: translations.en?.title ?? "",
    descriptionFr: translations.fr?.description ?? file?.offer.description ?? "",
    descriptionEn: translations.en?.description ?? "",
    instructionsFr: translations.fr?.instructions ?? file?.instructions ?? "",
    instructionsEn: translations.en?.instructions ?? "",
    requirements: file?.offer.requirements ?? "",
    reward: file ? microsToInput(file.offer.rewardMicros) : "",
    estimatedMinutes: file?.offer.estimatedMinutes ?? 5,
    maxPlaces: file?.maxPlaces ?? 100,
    countries: file ? file.offer.countries.filter((code) => code !== "*") : [],
    expiresAt: file?.offer.expiresAt ?? inThirtyDays(),
    validation: file?.validation ?? "MANUAL",
    expected: (file?.expected as Record<string, string | string[] | boolean> | null) ?? {},
    proofRequired: file?.proofRequired ?? false,
    reviewHours: file?.reviewHours ?? 72,
    fields: (file?.fields as z.input<typeof manualTaskSchema>["fields"] | null) ?? [{ id: "answer", type: "text", labelFr: "", labelEn: "", required: true, options: [] }],
    publish: false,
  });
  const submit = useSubmit(
    form,
    async (values) => {
      if (file) {
        await api(`/admin/tasks/${file.id}`, { method: "PUT", body: values });
        return;
      }
      const created = await api<{ id: string } | undefined>("/admin/tasks", { method: "POST", body: values });
      router.push(to(created?.id ? `/tasks/${created.id}` : "/tasks"));
    },
    { success: file ? t("saved") : t("created"), refresh: "/admin/tasks" },
  );
  const draft = !file || file.offer.status === "DRAFT";
  return (
    <form onSubmit={submit()} className="flex max-w-4xl flex-col gap-10" noValidate>
      <Block title={t("texts")} description={t("textsHint")}>
        <FormGrid>
          <TextField form={form} name="titleFr" label={t("titleFr")} />
          <TextField form={form} name="titleEn" label={t("titleEn")} />
          <AreaField form={form} name="descriptionFr" label={t("descriptionFr")} rows={3} />
          <AreaField form={form} name="descriptionEn" label={t("descriptionEn")} rows={3} />
          <AreaField form={form} name="instructionsFr" label={t("instructionsFr")} rows={6} />
          <AreaField form={form} name="instructionsEn" label={t("instructionsEn")} rows={6} />
        </FormGrid>
        <AreaField form={form} name="requirements" label={t("requirements")} optional rows={2} className="mt-4" />
      </Block>

      <Block title={t("terms")}>
        <FormGrid className="lg:grid-cols-3">
          <TextField form={form} name="reward" label={t("rewardUsd")} hint={t("rewardHint")} />
          <TextField form={form} name="estimatedMinutes" label={t("minutes")} type="number" />
          <TextField form={form} name="maxPlaces" label={t("maxPlaces")} type="number" hint={file ? t("placesTaken", { count: file.placesTaken }) : undefined} />
          <DateTimeField form={form} name="expiresAt" label={t("expires")} />
          <TextField form={form} name="reviewHours" label={t("reviewHours")} type="number" hint={t("reviewHoursHint")} />
          <SelectField
            form={form}
            name="validation"
            label={t("validation")}
            options={[
              { value: "MANUAL", label: t("validations.MANUAL") },
              { value: "AUTOMATIC", label: t("validations.AUTOMATIC") },
            ]}
          />
        </FormGrid>
        <div className="mt-4 flex flex-col gap-4">
          <ListField form={form} name="countries" label={t("countries")} hint={t("countriesHint")} optional />
          <CheckField form={form} name="proofRequired" label={t("proofRequired")} hint={t("proofRequiredHint")} />
        </div>
      </Block>

      <FieldBuilder form={form} />
      <ExpectedAnswers form={form} />

      <div className="flex flex-wrap items-center gap-4 border-t border-line pt-6">
        {draft ? <CheckField form={form} name="publish" label={t("publish")} hint={t("publishHint")} /> : null}
        <Button type="submit" pending={form.formState.isSubmitting} className="ml-auto">
          {file ? t("save") : t("create")}
        </Button>
      </div>
    </form>
  );
}

const FIELD_TYPES = ["text", "textarea", "number", "url", "select", "multiselect", "checkbox"] as const;

/** Constructeur de champs : chaque ligne décrit une question posée au membre. */
function FieldBuilder({ form }: { form: TaskForm }) {
  const t = useTranslations("admin.tasks.builder");
  const translate = useFieldError();
  const { fields, append, remove, move } = useFieldArray({ control: form.control, name: "fields" });
  const types = useWatch({ control: form.control, name: "fields" });
  const rootError = form.formState.errors.fields?.root?.message ?? form.formState.errors.fields?.message;
  return (
    <Block
      title={t("title")}
      description={t("hint")}
      actions={
        <Button type="button" size="sm" variant="secondary" disabled={fields.length >= 30} onClick={() => append({ id: `field_${fields.length + 1}`, type: "text", labelFr: "", labelEn: "", required: true, options: [] })}>
          <Plus />
          {t("add")}
        </Button>
      }
    >
      {rootError ? <p className="mb-3 text-[13px] text-danger">{translate(rootError)}</p> : null}
      <ol className="border-t border-line">
        {fields.map((field, index) => {
          const type = types?.[index]?.type ?? field.type;
          const withOptions = type === "select" || type === "multiselect";
          return (
            <li key={field.id} className={cn("animate-fade grid gap-4 border-b border-line py-5", stagger(index))}>
              <div className="flex items-center justify-between gap-3">
                <span className="tabular text-sm font-medium text-ink">{t("field", { index: index + 1 })}</span>
                <span className="flex gap-1">
                  <Button type="button" size="icon" variant="ghost" aria-label={t("up")} disabled={index === 0} onClick={() => move(index, index - 1)}>
                    <ArrowUp />
                  </Button>
                  <Button type="button" size="icon" variant="ghost" aria-label={t("down")} disabled={index === fields.length - 1} onClick={() => move(index, index + 1)}>
                    <ArrowDown />
                  </Button>
                  <Button type="button" size="icon" variant="ghost" aria-label={t("remove")} disabled={fields.length <= 1} onClick={() => remove(index)}>
                    <Trash2 />
                  </Button>
                </span>
              </div>
              <FormGrid className="lg:grid-cols-4">
                <TextField form={form} name={`fields.${index}.id`} label={t("id")} hint={t("idHint")} />
                <SelectField form={form} name={`fields.${index}.type`} label={t("type")} options={FIELD_TYPES.map((value) => ({ value, label: t(`types.${value}`) }))} />
                <TextField form={form} name={`fields.${index}.labelFr`} label={t("labelFr")} />
                <TextField form={form} name={`fields.${index}.labelEn`} label={t("labelEn")} />
              </FormGrid>
              {withOptions ? <ListField form={form} name={`fields.${index}.options`} label={t("options")} hint={t("optionsHint")} upper={false} multiline /> : null}
              <CheckField form={form} name={`fields.${index}.required`} label={t("required")} />
            </li>
          );
        })}
      </ol>
    </Block>
  );
}

/**
 * Réponses attendues, pour la validation automatique seulement : la
 * soumission conforme est acceptée sans examen humain.
 */
function ExpectedAnswers({ form }: { form: TaskForm }) {
  const t = useTranslations("admin.tasks.expected");
  const translate = useFieldError();
  const validation = useWatch({ control: form.control, name: "validation" });
  const fields = useWatch({ control: form.control, name: "fields" }) ?? [];
  const expected = useWatch({ control: form.control, name: "expected" }) ?? {};
  if (validation !== "AUTOMATIC") return null;
  const failure = form.formState.errors.expected;
  const error = typeof failure?.message === "string" ? failure.message : undefined;
  const write = (id: string, value: string | string[] | boolean | undefined) => {
    const next = { ...expected };
    if (value === undefined || value === "" || (Array.isArray(value) && !value.length)) delete next[id];
    else next[id] = value;
    form.setValue("expected", next, { shouldDirty: true, shouldValidate: form.formState.isSubmitted });
  };
  return (
    <Block title={t("title")} description={t("hint")}>
      {error ? <p className="mb-3 text-[13px] text-danger">{translate(error)}</p> : null}
      <ul className="border-t border-line">
        {fields.map((field, index) => {
          const id = field?.id ?? "";
          const current = expected[id];
          return (
            <li key={`${id}-${index}`} className="grid gap-2 border-b border-line py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] sm:items-center sm:gap-6">
              <span className="text-sm text-ink">
                {field?.labelFr || id}
                <span className="ml-2 font-mono text-xs text-muted">{id}</span>
              </span>
              {field?.type === "checkbox" ? (
                <label className="flex items-center gap-2 text-sm text-ink-2">
                  <Checkbox checked={current === true} onChange={(event) => write(id, event.target.checked ? true : undefined)} />
                  {t("mustBeChecked")}
                </label>
              ) : field?.type === "select" || field?.type === "multiselect" ? (
                <Select
                  aria-label={field.labelFr || id}
                  multiple={field.type === "multiselect"}
                  className={field.type === "multiselect" ? "h-auto py-1" : undefined}
                  value={field.type === "multiselect" ? (Array.isArray(current) ? current : []) : typeof current === "string" ? current : ""}
                  onChange={(event) => write(id, field.type === "multiselect" ? Array.from(event.target.selectedOptions, (option) => option.value) : event.target.value)}
                >
                  {field.type === "select" ? <option value="">{t("none")}</option> : null}
                  {(field.options ?? []).map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </Select>
              ) : (
                <Input aria-label={field?.labelFr || id} placeholder={t("none")} value={typeof current === "string" ? current : ""} onChange={(event) => write(id, event.target.value)} />
              )}
            </li>
          );
        })}
      </ul>
    </Block>
  );
}

/* --- Soumissions (CDC 6.5) ------------------------------------------------ */

interface TaskFieldShape {
  id: string;
  labelFr?: string;
  labelEn?: string;
}

export function SubmissionsScreen() {
  const t = useTranslations("admin.submissions");
  const { get } = useSearch();
  const list = useList<SubmissionRow>("/admin/submissions", ["status", "taskId"], 10);
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Filters>
        <ChoiceFilter label={t("status")} name="status" options={useStatusOptions("submission", ["SUBMITTED", "APPROVED", "REJECTED", "CONTESTED"])} />
        {get("taskId") ? <Badge tone="info">{t("filteredTask")}</Badge> : null}
      </Filters>
      {list.error && !list.rows ? <ErrorState error={list.error} onRetry={list.reload} /> : null}
      {list.loading && !list.rows ? <RowsSkeleton /> : null}
      {list.rows && !list.rows.length ? <Empty icon={<ClipboardCheck />} title={t("empty")} /> : null}
      {list.rows?.length ? (
        <ol className={cn("border-t border-line", list.stale && "opacity-50 transition-opacity")}>
          {list.rows.map((row, index) => (
            <Submission key={row.id} row={row} index={index} />
          ))}
        </ol>
      ) : null}
      {list.pagination && list.rows?.length ? <Pagination {...list.pagination} /> : null}
    </>
  );
}

/**
 * Une soumission : réponses données aux champs de la tâche, justificatifs,
 * décision. Un refus est toujours motivé, et le motif est montré au membre.
 */
function Submission({ row, index }: { row: SubmissionRow; index: number }) {
  const t = useTranslations("admin.submissions");
  const locale = useLocale();
  const session = useSession();
  const fields = (Array.isArray(row.task.fields) ? row.task.fields : []) as unknown as TaskFieldShape[];
  const answers = (row.answers && typeof row.answers === "object" && !Array.isArray(row.answers) ? row.answers : {}) as Record<string, unknown>;
  const show = (value: unknown): string => {
    if (Array.isArray(value)) return value.join(", ");
    if (typeof value === "boolean") return value ? t("yes") : t("no");
    if (value === null || value === undefined || value === "") return "—";
    return typeof value === "string" || typeof value === "number" ? String(value) : JSON.stringify(value);
  };
  const keys = [...fields.map((field) => field.id), ...Object.keys(answers).filter((key) => !fields.some((field) => field.id === key))];
  return (
    <li className={cn("animate-fade grid gap-6 border-b border-line py-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]", stagger(index))}>
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Status kind="submission" value={row.status} />
          <span className="text-[13px] text-muted">
            <When value={row.createdAt} relativeTime />
          </span>
        </div>
        <p className="font-medium text-ink">{row.task.offer.title}</p>
        <Person user={row.user} />
        <p className="text-[13px] text-muted">
          {countryLabel(row.user.country, locale)} · <Status kind="risk" value={row.user.riskLevel} /> · <Money micros={row.task.offer.rewardMicros} />
        </p>
        {row.rejectionReason ? <Notice tone="warning">{row.rejectionReason}</Notice> : null}
        {row.status === "SUBMITTED" || row.status === "CONTESTED" ? (
          session.can("submissions.review") ? (
            <div className="flex flex-wrap gap-2">
              <ReviewDialog row={row} decision="APPROVED" />
              <ReviewDialog row={row} decision="REJECTED" />
            </div>
          ) : null
        ) : (
          <p className="text-xs text-muted">{t("reviewed", { date: row.reviewedAt ? new Date(row.reviewedAt).toLocaleString(locale) : "—" })}</p>
        )}
      </div>
      <div className="min-w-0">
        <dl className="border-t border-line">
          {keys.map((key) => {
            const field = fields.find((item) => item.id === key);
            return (
              <div key={key} className="grid gap-1 border-b border-line py-2.5 sm:grid-cols-[minmax(0,180px)_minmax(0,1fr)] sm:gap-4">
                <dt className="text-[13px] text-muted">{(locale === "fr" ? field?.labelFr : field?.labelEn) ?? key}</dt>
                <dd className="whitespace-pre-line break-words text-sm text-ink">{show(answers[key])}</dd>
              </div>
            );
          })}
        </dl>
        {row.files.length ? (
          <ul className="mt-3 flex flex-col gap-1.5">
            {row.files.map((file) => (
              <li key={file.id}>
                <a href={`/api/v1/files/${file.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-sm text-accent hover:underline">
                  <FileText className="size-4" aria-hidden="true" />
                  {file.name}
                  <span className="text-xs text-muted">{Math.max(1, Math.round(file.size / 1024))} Ko</span>
                </a>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </li>
  );
}

function ReviewDialog({ row, decision }: { row: SubmissionRow; decision: "APPROVED" | "REJECTED" }) {
  const t = useTranslations("admin.submissions");
  const approve = decision === "APPROVED";
  return (
    <FormDialog
      trigger={
        <Button size="sm" variant={approve ? "primary" : "danger-outline"}>
          {approve ? <Check /> : <X />}
          {approve ? t("approve") : t("reject")}
        </Button>
      }
      title={approve ? t("approveTitle") : t("rejectTitle")}
      description={approve ? t("approveHint") : t("rejectHint")}
      schema={submissionReviewSchema}
      defaults={{ decision, reason: "" }}
      onSubmit={(values) => api(`/admin/submissions/${row.id}/review`, { method: "POST", body: values })}
      submitLabel={approve ? t("approve") : t("reject")}
      danger={!approve}
      success={approve ? t("approved") : t("rejected")}
      refresh={["/admin/submissions", "/admin/tasks", "/admin/queues"]}
    >
      {(form) => <AreaField form={form} name="reason" label={approve ? t("noteOptional") : t("reasonShown")} optional={approve} rows={3} />}
    </FormDialog>
  );
}

