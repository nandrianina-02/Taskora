"use client";

import { Badge, Button, Field, Input, Select, Switch, Textarea } from "@taskora/ui";
import { CATEGORY_CODES } from "@taskora/shared";
import { countryUpdateSchema, settingsUpdateSchema } from "@taskora/validation";
import { ArrowDown, ArrowUp, Flag, Globe2, Pencil, SlidersHorizontal } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { DataTable, Empty, ErrorState, RowsSkeleton } from "@/components/app/data";
import { Block, PageHeader } from "@/components/app/page";
import { api } from "@/lib/api";
import { percent, settingText } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { FormDialog, useAdminAction } from "../form-dialog";
import { AreaField, CheckField, Mono, SubNav, TextField, When } from "../kit";
import type { Setting, SettingsView } from "../types";

function SettingsFrame({ title, description, actions, children }: { title: string; description: string; actions?: ReactNode; children: ReactNode }) {
  const t = useTranslations("admin.settings.tabs");
  return (
    <>
      <PageHeader title={title} description={description} actions={actions} />
      <SubNav
        items={[
          { href: "/settings", label: t("settings"), exact: true },
          { href: "/settings/flags", label: t("flags") },
          { href: "/settings/countries", label: t("countries") },
          { href: "/settings/categories", label: t("categories") },
        ]}
      />
      {children}
    </>
  );
}

/* --- Paramètres (CDC 16.7) ------------------------------------------------- */

const GROUPS = ["platform", "rewards", "withdrawals", "referral", "fraud", "offers", "privacy"] as const;

/** Valeur courante : la base ne garde que ce qui a été modifié, le reste vaut la valeur par défaut. */
const currentOf = (setting: Setting): unknown => (setting.value === undefined || setting.value === null ? setting.fallback : setting.value);

/** Saisie d'un réglage sous forme de texte, telle qu'elle s'affiche dans le champ. */
function toInput(setting: Setting, value: unknown): string | boolean {
  if (setting.kind === "boolean") return value === true;
  if (setting.kind === "countries") return Array.isArray(value) ? value.map((item) => settingText(item)).join(", ") : "";
  return settingText(value);
}

/**
 * Saisie vers la valeur attendue par le serveur. Une saisie numérique
 * invalide part telle quelle : le schéma du réglage la refuse et l'erreur
 * nomme le réglage, ce qui vaut mieux qu'une correction silencieuse.
 */
function fromInput(setting: Setting, input: string | boolean): unknown {
  if (typeof input === "boolean") return input;
  const text = input.trim();
  if (setting.kind === "number" || setting.kind === "bps") return /^-?\d+$/.test(text) ? Number(text) : text;
  if (setting.kind === "countries")
    return text
      .split(/[\s,;]+/)
      .map((code) => code.toUpperCase())
      .filter(Boolean);
  return setting.kind === "text" ? input : text;
}

export function SettingsScreen() {
  const t = useTranslations("admin.settings");
  const { data, error, reload } = useApi<SettingsView>("/admin/settings");
  return (
    <SettingsFrame title={t("title")} description={t("description")}>
      {error && !data ? <ErrorState error={error} onRetry={reload} /> : null}
      {!data && !error ? <RowsSkeleton rows={10} /> : null}
      {data ? (
        <div className="flex flex-col gap-14">
          <SettingsEditor view={data} />
          <SettingsHistory view={data} />
        </div>
      ) : null}
    </SettingsFrame>
  );
}

function SettingsEditor({ view }: { view: SettingsView }) {
  const t = useTranslations("admin.settings");
  const session = useSession();
  const { attempt, pending } = useAdminAction();
  const [draft, setDraft] = useState<Record<string, string | boolean>>({});
  const [reason, setReason] = useState("");
  // Change à chaque enregistrement ou abandon : les lignes repartent fermées.
  const [round, setRound] = useState(0);
  const canManage = session.can("settings.manage");
  const canFinancial = session.can("settings.financial");

  const edit = (setting: Setting, input: string | boolean) =>
    setDraft((previous) => {
      const next = { ...previous };
      // Revenir à la valeur d'origine retire le réglage des modifications : rien d'inutile n'est journalisé.
      if (JSON.stringify(fromInput(setting, input)) === JSON.stringify(currentOf(setting))) delete next[setting.key];
      else next[setting.key] = input;
      return next;
    });

  const values = Object.fromEntries(
    Object.entries(draft).flatMap(([key, input]) => {
      const setting = view.settings.find((item) => item.key === key);
      return setting ? [[key, fromInput(setting, input)]] : [];
    }),
  );
  const count = Object.keys(values).length;
  const valid = settingsUpdateSchema.safeParse({ values, reason }).success;

  const save = async () => {
    const done = await attempt(() => api("/admin/settings", { method: "PATCH", body: { values, reason } }), { success: t("saved"), refresh: "/admin/settings" });
    if (done) {
      setDraft({});
      setReason("");
      setRound((value) => value + 1);
    }
  };

  return (
    <div className="flex flex-col gap-12">
      {GROUPS.map((group) => {
        const items = view.settings.filter((setting) => setting.group === group);
        if (!items.length) return null;
        return (
          <Block key={group} title={t(`groups.${group}`)} className="animate-rise">
            <ul className="border-t border-line">
              {items.map((setting) => (
                <SettingRow
                  key={`${setting.key}-${round}`}
                  setting={setting}
                  input={setting.key in draft ? draft[setting.key] : toInput(setting, currentOf(setting))}
                  changed={setting.key in draft}
                  locked={!canManage || (setting.financial && !canFinancial)}
                  onChange={(input) => edit(setting, input)}
                  onReset={() => edit(setting, toInput(setting, currentOf(setting)))}
                />
              ))}
            </ul>
          </Block>
        );
      })}
      {count ? (
        <div className="animate-fade sticky bottom-0 z-10 flex flex-col gap-3 border-t border-line-strong bg-canvas py-4 sm:flex-row sm:items-end">
          <Field label={t("reason")} hint={t("reasonHint")} className="flex-1">
            {(props) => <Input value={reason} onChange={(event) => setReason(event.target.value)} {...props} />}
          </Field>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                setDraft({});
                setReason("");
                setRound((value) => value + 1);
              }}
            >
              {t("discard")}
            </Button>
            <Button pending={pending} disabled={!valid} onClick={() => void save()}>
              {t("save", { count })}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Un réglage se lit d'abord : valeur actuelle et bouton « Modifier ». La
 * commande n'apparaît qu'au clic ; « Annuler » rend la valeur d'origine.
 */
function SettingRow({ setting, input, changed, locked, onChange, onReset }: { setting: Setting; input: string | boolean; changed: boolean; locked: boolean; onChange: (input: string | boolean) => void; onReset: () => void }) {
  const t = useTranslations("admin.settings");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const label = locale === "fr" ? setting.labelFr : setting.labelEn;
  const help = locale === "fr" ? setting.helpFr : setting.helpEn;
  const id = `setting-${setting.key.replace(".", "-")}`;
  const isDefault = JSON.stringify(currentOf(setting)) === JSON.stringify(setting.fallback);
  const show = useShow();
  const fallback = show(setting.fallback, setting.kind);
  const editing = open || changed;
  return (
    <li className="grid gap-3 border-b border-line py-4 sm:grid-cols-[1fr_22rem] sm:items-center sm:gap-8">
      <div className="min-w-0">
        {/* La clé technique reste lisible au survol, pour qui la cherche dans le journal. */}
        <label htmlFor={id} title={setting.key} className="flex flex-wrap items-center gap-x-2 text-sm text-ink">
          {label}
          {setting.financial ? <span className="text-xs text-muted">{t("financial")}</span> : null}
          {changed ? <span className="text-xs font-medium text-accent">{t("changed")}</span> : null}
        </label>
        {help ? <p className="mt-0.5 text-[13px] text-muted">{help}</p> : null}
        {isDefault ? null : <p className="mt-0.5 text-xs text-muted">{t("fallback", { value: fallback })}</p>}
      </div>
      {editing ? (
        <div className="animate-fade flex items-start gap-1">
          <div className="min-w-0 flex-1">
            <SettingControl id={id} setting={setting} input={input} locked={locked} onChange={onChange} />
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mt-1"
            onClick={() => {
              onReset();
              setOpen(false);
            }}
          >
            {tCommon("cancel")}
          </Button>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3 sm:justify-end">
          <span className="min-w-0 truncate text-sm text-ink-2">{show(currentOf(setting), setting.kind)}</span>
          {locked ? null : (
            <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(true)} aria-label={`${tCommon("edit")} : ${label}`}>
              <Pencil />
              {tCommon("edit")}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * Toutes les commandes partagent la même colonne, unité comprise : les champs
 * s'alignent d'un réglage à l'autre, qu'ils aient une unité ou non.
 */
function SettingControl({ id, setting, input, locked, onChange }: { id: string; setting: Setting; input: string | boolean; locked: boolean; onChange: (input: string | boolean) => void }) {
  const t = useTranslations("admin.settings");
  const locale = useLocale();
  const text = typeof input === "string" ? input : "";
  const unit = setting.kind === "usd" ? "USD" : setting.kind === "bps" ? t("bps") : null;
  let control: ReactNode;
  if (setting.kind === "boolean") {
    control = (
      <div className="flex h-10 items-center justify-end gap-3">
        <span className="text-[13px] text-ink-2">{input === true ? t("on") : t("off")}</span>
        <Switch id={id} checked={input === true} disabled={locked} onCheckedChange={(checked) => onChange(checked)} />
      </div>
    );
  } else if (setting.kind === "choice") {
    control = (
      <Select id={id} value={text} disabled={locked} onChange={(event) => onChange(event.target.value)}>
        {(setting.choices ?? []).map((choice) => (
          <option key={choice} value={choice}>
            {t.has(`choices.${choice}` as Parameters<typeof t>[0]) ? t(`choices.${choice}` as Parameters<typeof t>[0]) : choice}
          </option>
        ))}
      </Select>
    );
  } else if (setting.kind === "text" && setting.key.startsWith("platform.maintenance")) {
    // Les messages de maintenance tiennent sur plusieurs lignes ; les autres textes sont courts.
    control = <Textarea id={id} rows={2} value={text} disabled={locked} onChange={(event) => onChange(event.target.value)} />;
  } else {
    control = (
      <>
        <Input id={id} value={text} disabled={locked} inputMode={setting.kind === "number" || setting.kind === "bps" ? "numeric" : setting.kind === "usd" ? "decimal" : undefined} placeholder={setting.kind === "countries" ? "MG, FR" : undefined} onChange={(event) => onChange(event.target.value)} />
        {setting.kind === "bps" && /^\d+$/.test(text.trim()) ? <span className="mt-1 block text-xs text-muted">{percent(Number(text), locale)}</span> : null}
      </>
    );
  }
  return (
    <div className="flex items-start gap-2">
      <div className="min-w-0 flex-1">{control}</div>
      <span className="flex h-10 w-9 shrink-0 items-center text-[13px] text-muted">{unit}</span>
    </div>
  );
}

/** Valeur lisible dans l'historique : oui ou non, pourcentage, liste de pays. */
function useShow() {
  const tCommon = useTranslations("common");
  const locale = useLocale();
  return (value: unknown, kind?: Setting["kind"]): string => {
    if (value === null || value === undefined || value === "") return "—";
    if (typeof value === "boolean") return value ? tCommon("yes") : tCommon("no");
    if (Array.isArray(value)) return value.length ? value.map((item) => settingText(item)).join(", ") : "—";
    if (kind === "bps" && typeof value === "number") return percent(value, locale);
    if (kind === "usd") return `${settingText(value)} $`;
    return settingText(value) || "—";
  };
}

function SettingsHistory({ view }: { view: SettingsView }) {
  const t = useTranslations("admin.settings.history");
  const locale = useLocale();
  const show = useShow();
  const byKey = new Map(view.settings.map((setting) => [setting.key as string, setting]));
  return (
    <Block title={t("title")} description={t("description")}>
      <DataTable
        rows={view.history}
        rowKey={(row) => row.id}
        empty={<Empty icon={<SlidersHorizontal />} title={t("empty")} />}
        columns={[
          {
            key: "setting",
            header: t("setting"),
            cell: (row) => {
              const setting = byKey.get(row.key);
              return (
                <span className="flex max-w-xs flex-col">
                  <span className="text-ink">{setting ? (locale === "fr" ? setting.labelFr : setting.labelEn) : row.key}</span>
                  <Mono className="text-xs">{row.key}</Mono>
                </span>
              );
            },
          },
          {
            key: "change",
            header: t("change"),
            cell: (row) => {
              const kind = byKey.get(row.key)?.kind;
              return (
                <span className="text-[13px]">
                  <span className="text-muted line-through">{show(row.before, kind)}</span> <span className="text-ink">{show(row.after, kind)}</span>
                </span>
              );
            },
          },
          { key: "who", header: t("actor"), cell: (row) => <span className="text-[13px] text-ink-2">{row.actor ?? "—"}</span> },
          { key: "reason", header: t("reason"), cell: (row) => <span className="line-clamp-2 max-w-sm text-[13px] text-ink-2">{row.reason ?? "—"}</span> },
          { key: "date", header: t("date"), cell: (row) => <When value={row.createdAt} /> },
        ]}
      />
    </Block>
  );
}

/* --- Fonctions activables -------------------------------------------------- */

export function FlagsScreen() {
  const t = useTranslations("admin.settings.flags");
  const locale = useLocale();
  const session = useSession();
  const { attempt } = useAdminAction();
  const { data, error, reload } = useApi<SettingsView>("/admin/settings");
  const canManage = session.can("settings.manage");
  const toggle = (key: string, enabled: boolean) => attempt(() => api(`/admin/settings/flags/${key}`, { method: "PUT", body: { enabled } }), { success: enabled ? t("enabledDone") : t("disabledDone"), refresh: "/admin/settings" });
  return (
    <SettingsFrame title={t("title")} description={t("description")}>
      {error && !data ? <ErrorState error={error} onRetry={reload} /> : null}
      {!data && !error ? <RowsSkeleton rows={5} /> : null}
      {data && !data.flags.length ? <Empty icon={<Flag />} title={t("empty")} /> : null}
      {data?.flags.length ? (
        <ul className="animate-fade border-t border-line">
          {data.flags.map((flag) => (
            <li key={flag.key} className="flex items-center justify-between gap-6 border-b border-line py-4">
              <div className="min-w-0">
                <label htmlFor={`flag-${flag.key}`} className="text-sm text-ink">
                  {locale === "fr" ? flag.descriptionFr : flag.descriptionEn}
                </label>
                <p className="mt-0.5 text-xs text-muted">
                  <Mono className="text-xs">{flag.key}</Mono> · {t("updated")} <When value={flag.updatedAt} />
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <span className="text-[13px] text-ink-2">{flag.enabled ? t("on") : t("off")}</span>
                <Switch id={`flag-${flag.key}`} checked={flag.enabled} disabled={!canManage} onCheckedChange={(checked) => void toggle(flag.key, checked)} />
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </SettingsFrame>
  );
}

/* --- Pays (CDC 3.2, 17.2) ------------------------------------------------- */

type CountryRow = SettingsView["countries"][number];
type CategoryRow = SettingsView["categories"][number];

export function CountriesScreen() {
  const t = useTranslations("admin.settings.countries");
  const locale = useLocale();
  const session = useSession();
  const { attempt } = useAdminAction();
  const { data, error, loading, reload } = useApi<SettingsView>("/admin/settings");
  const canManage = session.can("settings.manage");
  // La liste publique des pays sert aussi l'inscription : elle doit suivre.
  const patch = (code: string, body: Record<string, boolean>) => attempt(() => api(`/admin/settings/countries/${code}`, { method: "PATCH", body }), { success: t("saved"), refresh: ["/admin/settings", "/public/countries"] });
  return (
    <SettingsFrame title={t("title")} description={t("description")}>
      <DataTable
        rows={data?.countries}
        loading={loading}
        error={error}
        onRetry={reload}
        rowKey={(row) => row.code}
        empty={<Empty icon={<Globe2 />} title={t("empty")} />}
        columns={[
          {
            key: "name",
            header: t("country"),
            cell: (row) => (
              <span className="flex flex-col">
                <span className={row.enabled ? "text-ink" : "text-ink-2"}>{locale === "fr" ? row.nameFr : row.nameEn}</span>
                <Mono className="text-xs">
                  {row.code} · {row.currency}
                  {row.notes ? ` · ${row.notes}` : ""}
                </Mono>
              </span>
            ),
          },
          { key: "enabled", header: t("enabled"), cell: (row) => <Switch aria-label={t("enabled")} checked={row.enabled} disabled={!canManage} onCheckedChange={(checked) => void patch(row.code, { enabled: checked })} /> },
          { key: "signup", header: t("signupAllowed"), cell: (row) => <Switch aria-label={t("signupAllowed")} checked={row.signupAllowed} disabled={!canManage} onCheckedChange={(checked) => void patch(row.code, { signupAllowed: checked })} /> },
          { key: "age", header: t("minAge"), align: "right", cell: (row) => <span className="tabular">{row.minAge}</span> },
          { key: "edit", header: <span className="sr-only">{t("edit")}</span>, align: "right", cell: (row) => (canManage ? <CountryDialog country={row} /> : null) },
        ]}
      />
    </SettingsFrame>
  );
}

function CountryDialog({ country }: { country: CountryRow }) {
  const t = useTranslations("admin.settings.countries");
  const locale = useLocale();
  return (
    <FormDialog
      trigger={
        <Button size="sm" variant="ghost">
          {t("edit")}
        </Button>
      }
      title={locale === "fr" ? country.nameFr : country.nameEn}
      description={t("editHint")}
      schema={countryUpdateSchema}
      defaults={{ enabled: country.enabled, signupAllowed: country.signupAllowed, minAge: country.minAge, notes: country.notes ?? "" }}
      onSubmit={(values) => api(`/admin/settings/countries/${country.code}`, { method: "PATCH", body: { ...values, notes: values.notes || null } })}
      submitLabel={t("save")}
      success={t("saved")}
      refresh={["/admin/settings", "/public/countries"]}
    >
      {(form) => (
        <>
          <TextField form={form} name="minAge" label={t("minAge")} type="number" hint={t("minAgeHint")} />
          <CheckField form={form} name="enabled" label={t("enabledField")} hint={t("enabledHint")} />
          <CheckField form={form} name="signupAllowed" label={t("signupField")} hint={t("signupHint")} />
          <AreaField form={form} name="notes" label={t("notes")} hint={t("notesHint")} optional rows={2} />
        </>
      )}
    </FormDialog>
  );
}

/* --- Catégories de missions ------------------------------------------------ */

export function CategoriesScreen() {
  const t = useTranslations("admin.settings.categories");
  const tCategory = useTranslations("categories");
  const session = useSession();
  const { attempt, pending } = useAdminAction();
  const { data, error, reload } = useApi<SettingsView>("/admin/settings");
  const canManage = session.can("settings.manage");
  const visible = data?.categories.filter((category) => category.enabled) ?? [];
  const hidden = data?.categories.filter((category) => !category.enabled) ?? [];
  const name = (category: CategoryRow) => ((CATEGORY_CODES as readonly string[]).includes(category.code) ? tCategory(category.code as (typeof CATEGORY_CODES)[number]) : category.code);
  const refresh = ["/admin/settings", "/public/categories"];

  /**
   * Échange de rang avec la voisine. Deux rangs égaux (données anciennes)
   * imposent de renuméroter toutes les catégories visibles de dix en dix.
   */
  const move = (index: number, offset: -1 | 1) => {
    const current = visible[index];
    const neighbour = visible[index + offset];
    if (!current || !neighbour) return Promise.resolve(false);
    if (current.sortOrder !== neighbour.sortOrder) {
      return attempt(
        () =>
          Promise.all([
            api(`/admin/settings/categories/${current.code}`, { method: "PATCH", body: { sortOrder: neighbour.sortOrder } }),
            api(`/admin/settings/categories/${neighbour.code}`, { method: "PATCH", body: { sortOrder: current.sortOrder } }),
          ]),
        { success: t("moved"), refresh },
      );
    }
    const order = visible.map((category) => category.code);
    order.splice(index, 1);
    order.splice(index + offset, 0, current.code);
    return attempt(() => Promise.all(order.map((code, position) => api(`/admin/settings/categories/${code}`, { method: "PATCH", body: { sortOrder: (position + 1) * 10 } }))), { success: t("moved"), refresh });
  };
  const toggle = (code: string, enabled: boolean) => attempt(() => api(`/admin/settings/categories/${code}`, { method: "PATCH", body: { enabled } }), { success: enabled ? t("shown") : t("hiddenDone"), refresh });

  return (
    <SettingsFrame title={t("title")} description={t("description")}>
      {error && !data ? <ErrorState error={error} onRetry={reload} /> : null}
      {!data && !error ? <RowsSkeleton rows={8} /> : null}
      {data ? (
        <div className="flex flex-col gap-12">
          <Block title={t("visible")} description={t("visibleHint")}>
            <ul className="animate-fade border-t border-line">
              {visible.map((category, index) => (
                <li key={category.code} className="flex items-center justify-between gap-6 border-b border-line py-3">
                  <div className="min-w-0">
                    <p className="text-sm text-ink">{name(category)}</p>
                    <p className="text-xs text-muted">
                      <Mono className="text-xs">{category.code}</Mono> · {t("offers", { count: category.activeOffers })}
                    </p>
                  </div>
                  {canManage ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <Button size="sm" variant="ghost" aria-label={t("up")} disabled={index === 0 || pending} onClick={() => void move(index, -1)}>
                        <ArrowUp />
                      </Button>
                      <Button size="sm" variant="ghost" aria-label={t("down")} disabled={index === visible.length - 1 || pending} onClick={() => void move(index, 1)}>
                        <ArrowDown />
                      </Button>
                      <Button size="sm" variant="secondary" disabled={pending} onClick={() => void toggle(category.code, false)}>
                        {t("hide")}
                      </Button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </Block>
          {hidden.length ? (
            <Block title={t("hidden")} description={t("hiddenHint")}>
              <ul className="animate-fade border-t border-line">
                {hidden.map((category) => (
                  <li key={category.code} className="flex items-center justify-between gap-6 border-b border-line py-3">
                    <div className="min-w-0">
                      <p className="text-sm text-ink-2">{name(category)}</p>
                      <p className="text-xs text-muted">
                        <Mono className="text-xs">{category.code}</Mono> · {t("offers", { count: category.activeOffers })}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Badge>{t("hiddenBadge")}</Badge>
                      {canManage ? (
                        <Button size="sm" variant="secondary" disabled={pending} onClick={() => void toggle(category.code, true)}>
                          {t("show")}
                        </Button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            </Block>
          ) : null}
        </div>
      ) : null}
    </SettingsFrame>
  );
}
