"use client";

import {
  Badge,
  Button,
  Card,
  Checkbox,
  Field,
  Input,
  Notice,
  Select,
  Textarea,
  cn,
} from "@taskora/ui";
import {
  ArrowLeft,
  Check,
  CircleCheck,
  Clock,
  ExternalLink,
  Play,
  Send,
} from "lucide-react";
import NextLink from "next/link";
import { useParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Block, Details, PageHeader } from "@/components/app/page";
import { ErrorState, Money, RowsSkeleton, Status } from "@/components/app/data";
import { launchInNewTab } from "@/components/member/launch";
import { CategoryArt } from "@/components/art";
import { ProgressSteps } from "@/components/progress-steps";
import { Uploads, type UploadedFile } from "@/components/member/uploads";
import { CATEGORY_ICONS } from "@/components/site/blocks";
import { api } from "@/lib/api";
import type { OfferDetail, OfferStart } from "@/lib/api-types";
import { date } from "@/lib/format";
import { renderMarkdown } from "@/lib/markdown";
import { useAction, useApi } from "@/lib/hooks";

interface TaskField {
  id: string;
  type:
    | "text"
    | "textarea"
    | "number"
    | "url"
    | "select"
    | "multiselect"
    | "checkbox";
  labelFr: string;
  labelEn: string;
  required: boolean;
  options: string[];
}
type Answer = string | string[] | boolean;

const FINISHED = [
  "SUBMITTED",
  "PENDING",
  "COMPLETED",
  "REJECTED",
  "CANCELLED",
  "DISPUTED",
];

/** Formulaire d'une micro-tâche interne (CDC 6.6) : champs définis par l'équipe, justificatifs facultatifs ou exigés. */
function TaskForm({
  offer,
  clickId,
  onDone,
}: {
  offer: OfferDetail;
  clickId: string;
  onDone: () => void;
}) {
  const t = useTranslations("member.mission.task");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const task = offer.task!;
  const fields = (Array.isArray(task.fields)
    ? task.fields
    : []) as unknown as TaskField[];
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const { run, pending } = useAction();
  const setAnswer = (id: string, value: Answer) =>
    setAnswers((current) => ({ ...current, [id]: value }));
  const missing = fields.some((field) => {
    if (!field.required) return false;
    const value = answers[field.id];
    return field.type === "checkbox"
      ? value !== true
      : Array.isArray(value)
        ? value.length === 0
        : !String(value ?? "").trim();
  });
  const blocked = missing || (task.proofRequired && files.length === 0);

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        void run(
          () =>
            api(`/offers/${offer.id}/submit`, {
              body: { clickId, answers, fileIds: files.map((file) => file.id) },
            }),
          { success: t("submitted"), refresh: ["/offers", "/users/me"] },
        ).then((result) => {
          if (result !== undefined) onDone();
        });
      }}
    >
      {fields.map((field) => {
        const label = locale === "fr" ? field.labelFr : field.labelEn;
        const value = answers[field.id];
        if (field.type === "checkbox") {
          return (
            <label
              key={field.id}
              className="flex items-start gap-3 text-sm text-ink"
            >
              <Checkbox
                checked={value === true}
                onChange={(event) => setAnswer(field.id, event.target.checked)}
                className="mt-0.5"
              />
              <span>{label}</span>
            </label>
          );
        }
        if (field.type === "multiselect") {
          const chosen = Array.isArray(value) ? value : [];
          return (
            <fieldset key={field.id}>
              <legend className="mb-2 text-sm font-medium text-ink">
                {label}
                {field.required ? null : (
                  <span className="ml-2 text-xs font-normal text-muted">
                    {tCommon("optional")}
                  </span>
                )}
              </legend>
              <div className="flex flex-col gap-2">
                {field.options.map((option) => (
                  <label
                    key={option}
                    className="flex items-center gap-3 text-sm text-ink-2"
                  >
                    <Checkbox
                      checked={chosen.includes(option)}
                      onChange={(event) =>
                        setAnswer(
                          field.id,
                          event.target.checked
                            ? [...chosen, option]
                            : chosen.filter((item) => item !== option),
                        )
                      }
                    />
                    {option}
                  </label>
                ))}
              </div>
            </fieldset>
          );
        }
        return (
          <Field
            key={field.id}
            label={label}
            optional={field.required ? undefined : tCommon("optional")}
          >
            {(props) =>
              field.type === "textarea" ? (
                <Textarea
                  rows={4}
                  maxLength={5000}
                  value={typeof value === "string" ? value : ""}
                  onChange={(event) => setAnswer(field.id, event.target.value)}
                  {...props}
                />
              ) : field.type === "select" ? (
                <Select
                  value={typeof value === "string" ? value : ""}
                  onChange={(event) => setAnswer(field.id, event.target.value)}
                  {...props}
                >
                  <option value="">{t("choose")}</option>
                  {field.options.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </Select>
              ) : (
                <Input
                  type={
                    field.type === "number"
                      ? "number"
                      : field.type === "url"
                        ? "url"
                        : "text"
                  }
                  inputMode={field.type === "number" ? "decimal" : undefined}
                  maxLength={5000}
                  value={typeof value === "string" ? value : ""}
                  onChange={(event) => setAnswer(field.id, event.target.value)}
                  {...props}
                />
              )
            }
          </Field>
        );
      })}
      <Uploads
        purpose="proof"
        files={files}
        onChange={setFiles}
        label={
          task.proofRequired
            ? t("proof")
            : `${t("proof")} (${tCommon("optional").toLowerCase()})`
        }
        hint={t("proofHint")}
      />
      <div>
        <Button type="submit" pending={pending} disabled={blocked}>
          <Send />
          {t("submit")}
        </Button>
      </div>
    </form>
  );
}

/** Étape du suivi atteinte par une mission : commencée, envoyée, validation du partenaire, validée. */
const MISSION_STEP: Record<string, number> = { STARTED: 0, SUBMITTED: 1, PENDING: 2, DISPUTED: 2, COMPLETED: 3 };
const STOPPED_MISSION = ["REJECTED", "CANCELLED", "EXPIRED"];

export default function MissionPage() {
  const t = useTranslations("member.mission");
  const tMissions = useTranslations("member.missions");
  const tCategory = useTranslations("categories");
  const locale = useLocale();
  const { id } = useParams<{ id: string }>();
  const offer = useApi<OfferDetail>(`/offers/${id}`);
  const { run, pending } = useAction();
  const [launch, setLaunch] = useState<
    (OfferStart & { opened?: boolean }) | null
  >(null);
  const [submitted, setSubmitted] = useState(false);
  const data = offer.data;

  const back = (
    <NextLink
      href={`/${locale}/app/missions`}
      className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      {t("back")}
    </NextLink>
  );

  if (offer.error && !data) {
    return (
      <>
        <PageHeader title={tMissions("title")} back={back} />
        <ErrorState error={offer.error} onRetry={offer.reload} />
      </>
    );
  }
  if (!data) return <RowsSkeleton rows={6} />;

  const Icon = CATEGORY_ICONS[data.category] ?? CATEGORY_ICONS.MICROTASK;
  const category = data.category as Parameters<typeof tCategory>[0];
  const done = Boolean(
    data.status &&
    FINISHED.includes(data.status) &&
    !data.repeatable &&
    data.goals.length <= 1,
  );
  const canStart = data.available && !done && !submitted;

  const start = async () => {
    if (data.launchMethod === "REDIRECT") {
      const result = await launchInNewTab(() =>
        run(
          () => api<OfferStart>(`/offers/${data.id}/start`, { method: "POST" }),
          { refresh: "/offers" },
        ),
      );
      if (result) setLaunch(result);
      return;
    }
    const result = await run(
      () => api<OfferStart>(`/offers/${data.id}/start`, { method: "POST" }),
      { refresh: "/offers/history" },
    );
    if (result) setLaunch(result);
  };

  return (
    <>
      <PageHeader
        back={back}
        title={
          <span className="flex items-start gap-3">
            <Icon
              className="mt-1.5 size-6 shrink-0 text-ink-2"
              aria-hidden="true"
            />
            {data.title}
          </span>
        }
        description={`${tCategory.has(category) ? tCategory(category) : data.category} · ${data.partner.internal ? tMissions("internal") : tMissions("by", { partner: data.partner.name })}`}
        actions={
          // Sur grand écran, le bouton vit dans le panneau de la récompense, à côté du montant.
          canStart ? (
            <Button
              size="lg"
              pending={pending}
              onClick={() => void start()}
              className="lg:hidden"
            >
              {data.launchMethod === "REDIRECT" ? <ExternalLink /> : <Play />}
              {data.status === "STARTED" ? t("resume") : t("start")}
            </Button>
          ) : null
        }
      />

      <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-10">
          {/* Visuel du partenaire s'il en fournit un, sinon la scène de la catégorie. */}
          <div className="animate-rise relative h-36 overflow-hidden rounded-xl border border-line sm:h-44">
            {data.imageUrl ? (
              <img src={data.imageUrl} alt="" className="size-full object-cover" />
            ) : (
              <CategoryArt code={data.category} animated className="size-full" />
            )}
          </div>
          {data.status && (data.status in MISSION_STEP || STOPPED_MISSION.includes(data.status)) ? (
            <ProgressSteps
              label={t("progress")}
              steps={[t("steps.started"), t("steps.submitted"), t("steps.review"), t("steps.validated")]}
              current={MISSION_STEP[data.status] ?? (data.status === "REJECTED" ? 2 : 0)}
              failed={STOPPED_MISSION.includes(data.status)}
              celebrate={{ key: `mission-done:${data.id}:${String(data.startedAt)}`, at: data.completedAt }}
            />
          ) : null}
          {!data.available ? (
            <Notice tone="warning">{t("unavailable")}</Notice>
          ) : null}
          {done || submitted ? (
            <Notice tone="success" icon={<CircleCheck />}>
              {submitted ? t("task.submitted") : t("done")}
            </Notice>
          ) : null}

          {launch?.method === "REDIRECT" ? (
            <Notice tone="info">
              <p>{t("opened")}</p>
              {launch.url ? (
                <p>
                  {t("popup")}{" "}
                  <a
                    href={launch.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-accent underline"
                  >
                    {t("openLink")}
                  </a>
                </p>
              ) : null}
            </Notice>
          ) : null}

          {launch?.method === "IFRAME" && launch.url ? (
            <div className="animate-fade border border-line">
              <iframe
                src={launch.url}
                title={t("iframe")}
                className="h-[70vh] min-h-[480px] w-full"
                // Le mur du partenaire s'exécute isolé : ni accès au site, ni navigation de la page Taskora.
                sandbox="allow-scripts allow-forms allow-same-origin allow-popups allow-popups-to-escape-sandbox"
                referrerPolicy="no-referrer"
              />
            </div>
          ) : null}

          <section className="animate-rise stagger-1">
            <p className="max-w-[68ch] whitespace-pre-line text-[15px] leading-relaxed text-ink-2">
              {data.description}
            </p>
            {data.requirements ? (
              <div className="mt-6">
                <h2 className="text-sm font-semibold text-ink">
                  {t("requirements")}
                </h2>
                <p className="mt-2 max-w-[68ch] whitespace-pre-line text-sm leading-relaxed text-ink-2">
                  {data.requirements}
                </p>
              </div>
            ) : null}
          </section>

          {data.goals.length > 1 ? (
            <Block title={t("goals")}>
              <ol className="border-t border-line">
                {data.goals.map((goal) => (
                  <li
                    key={goal.id}
                    className="flex items-center gap-4 border-b border-line py-3 text-sm"
                  >
                    <span
                      className={cn(
                        "flex size-5 shrink-0 items-center justify-center rounded-full border",
                        goal.reached
                          ? "border-gain bg-gain text-canvas"
                          : "border-line-strong",
                      )}
                    >
                      {goal.reached ? (
                        <Check className="size-3" aria-label={t("reached")} />
                      ) : null}
                    </span>
                    <span
                      className={cn(
                        "flex-1",
                        goal.reached ? "text-muted" : "text-ink",
                      )}
                    >
                      {goal.name}
                    </span>
                    {goal.minutes ? (
                      <span className="text-xs text-muted">
                        {tMissions("minutes", { count: goal.minutes })}
                      </span>
                    ) : null}
                    <Money
                      micros={goal.rewardMicros}
                      gain
                      className="font-medium"
                    />
                  </li>
                ))}
              </ol>
            </Block>
          ) : null}

          {data.task ? (
            <Block title={t("task.instructions")}>
              <div
                className="prose-taskora max-w-[68ch] text-[15px]"
                dangerouslySetInnerHTML={{
                  __html: renderMarkdown(data.task.instructions),
                }}
              />
              <div className="mt-8 border-t border-line pt-6">
                {launch?.method === "INTERNAL" && !submitted ? (
                  <TaskForm
                    offer={data}
                    clickId={launch.clickId}
                    onDone={() => setSubmitted(true)}
                  />
                ) : !submitted && canStart ? (
                  <p className="text-sm text-muted">{t("task.startFirst")}</p>
                ) : null}
              </div>
            </Block>
          ) : null}
        </div>

        <aside className="animate-rise stagger-2 lg:sticky lg:top-24 lg:self-start">
          <Card className="p-5">
            <p className="text-[13px] text-muted">{t("reward")}</p>
            <p className="mt-1 font-display text-4xl font-bold text-highlight">
              <Money micros={data.rewardMicros} />
            </p>
            {data.variableReward ? (
              <Badge className="mt-2">{tMissions("variable")}</Badge>
            ) : null}
            {canStart ? (
              <Button
                size="lg"
                pending={pending}
                onClick={() => void start()}
                className="mt-5 hidden w-full lg:inline-flex"
              >
                {data.launchMethod === "REDIRECT" ? <ExternalLink /> : <Play />}
                {data.status === "STARTED" ? t("resume") : t("start")}
              </Button>
            ) : null}
            <Details
              compact
              className="mt-6"
              rows={[
                {
                  label: t("status"),
                  value: <Status kind="attempt" value={data.status} />,
                  hidden: !data.status,
                },
                {
                  label: t("duration"),
                  value: data.estimatedMinutes ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Clock
                        className="size-3.5 text-muted"
                        aria-hidden="true"
                      />
                      {tMissions("minutes", { count: data.estimatedMinutes })}
                    </span>
                  ) : (
                    "—"
                  ),
                },
                {
                  label: t("devices"),
                  value: data.devices.length
                    ? data.devices
                        .map((device) =>
                          tMissions.has(`devices.${device}` as never)
                            ? tMissions(
                                `devices.${device}` as Parameters<
                                  typeof tMissions
                                >[0],
                              )
                            : device,
                        )
                        .join(", ")
                    : tMissions("filters.anyDevice"),
                },
                {
                  label: t("hold"),
                  value: tMissions("hold", { days: data.holdDays }),
                },
                {
                  label: t("expires"),
                  value: date(data.expiresAt, locale, "day"),
                  hidden: !data.expiresAt,
                },
                {
                  label: t("task.places", {
                    count: data.task?.placesLeft ?? 0,
                  }),
                  value: data.task
                    ? data.task.validation === "AUTOMATIC"
                      ? t("task.automatic")
                      : t("task.review", { hours: data.task.reviewHours })
                    : null,
                  hidden: !data.task,
                },
              ]}
            />
          </Card>
        </aside>
      </div>
    </>
  );
}
