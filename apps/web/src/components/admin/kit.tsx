"use client";

import { Checkbox, Field, Input, Select, Textarea, cn, useActiveIndicator } from "@taskora/ui";
import { ArrowLeft, Search } from "lucide-react";
import NextLink from "next/link";
import { usePathname } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { get, useController, type FieldValues, type Path, type UseFormReturn } from "react-hook-form";
import type { Page } from "@/lib/api-types";
import { date, relative } from "@/lib/format";
import { useFieldError } from "@/lib/forms";
import { useApi } from "@/lib/hooks";
import { apiQuery, useSearch } from "@/lib/search";
import type { PersonLike } from "./types";

/* --- Liens ---------------------------------------------------------------- */

/** Adresse d'un écran de l'administration ; identique dans les deux langues. */
export function useAdminHref() {
  const locale = useLocale();
  return (path: string) => `/${locale}/admin${path}`;
}

export function AdminLink({ href, className, children, ...props }: Omit<ComponentProps<typeof NextLink>, "href"> & { href: string }) {
  const to = useAdminHref();
  return (
    <NextLink href={to(href)} className={cn("text-ink underline-offset-4 hover:text-accent hover:underline", className)} {...props}>
      {children}
    </NextLink>
  );
}

export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  const to = useAdminHref();
  return (
    <NextLink href={to(href)} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
      <ArrowLeft className="size-4" aria-hidden="true" />
      {children}
    </NextLink>
  );
}

/**
 * Sous-navigation d'une rubrique (Finances, Contenu…). Un filet souligne
 * l'onglet courant : pas d'onglets en pastilles, qui alourdissent l'écran.
 */
export function SubNav({ items }: { items: { href: string; label: string; exact?: boolean; hidden?: boolean }[] }) {
  const to = useAdminHref();
  const pathname = usePathname();
  const nav = useRef<HTMLElement>(null);
  const indicator = useRef<HTMLSpanElement>(null);
  // Chaque écran de la rubrique porte sa sous-navigation : la mémoire, clé sur la rubrique, fait glisser le filet d'un écran à l'autre.
  useActiveIndicator({ container: nav, indicator, active: pathname, memoryKey: `subnav:${items[0]?.href ?? ""}` });
  return (
    <nav ref={nav} className="group/tabs animate-fade relative -mt-4 mb-8 flex gap-6 overflow-x-auto border-b border-line" aria-label="Rubrique">
      <span ref={indicator} aria-hidden="true" className="pointer-events-none absolute bottom-0 left-0 h-0.5 w-px origin-left bg-accent opacity-0 transition-transform duration-(--motion-control) ease-(--ease-out-soft)" />
      {items
        .filter((item) => !item.hidden)
        .map((item) => {
          const href = to(item.href);
          const active = item.exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
          return (
            <NextLink
              key={item.href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn("-mb-px whitespace-nowrap border-b-2 py-2.5 text-sm transition-[color,border-color] duration-(--motion-micro)", active ? "border-accent font-medium text-ink group-data-[indicator=ready]/tabs:border-transparent" : "border-transparent text-muted hover:border-line-strong hover:text-ink")}
            >
              {item.label}
            </NextLink>
          );
        })}
    </nav>
  );
}

/* --- Listes filtrées ------------------------------------------------------ */

/**
 * Liste paginée dont les filtres vivent dans l'adresse : un écran filtré se
 * partage entre collègues et survit au rechargement.
 */
export function useList<T>(base: string, keys: string[], perPage = 20) {
  const search = useSearch();
  const path = `${base}${apiQuery(search.params, keys, { page: search.page, perPage })}`;
  const result = useApi<Page<T>>(path, { keep: true });
  const data = result.data;
  return {
    ...result,
    search,
    rows: data?.items,
    pagination: data ? { page: data.page, perPage: data.perPage, total: data.total, onPage: (page: number) => search.set({ page }, { keepPage: true }) } : undefined,
  };
}

export function Filters({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("animate-fade mb-5 flex flex-wrap items-end gap-3", className)}>{children}</div>;
}

/** Recherche libre : l'adresse n'est mise à jour qu'une fois la frappe posée. */
export function SearchFilter({ label, name = "q", className }: { label: string; name?: string; className?: string }) {
  const { get: read, set } = useSearch();
  const initial = read(name);
  const [text, setText] = useState(initial);
  useEffect(() => {
    if (text.trim() === initial) return;
    const timer = window.setTimeout(() => set({ [name]: text.trim() }), 350);
    return () => window.clearTimeout(timer);
  }, [text, initial, name, set]);
  return (
    <label className={cn("relative block w-full sm:w-72", className)}>
      <span className="sr-only">{label}</span>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
      <Input type="search" value={text} onChange={(event) => setText(event.target.value)} placeholder={label} className="pl-9" />
    </label>
  );
}

export function ChoiceFilter({ label, name, options, className }: { label: string; name: string; options: { value: string; label: string }[]; className?: string }) {
  const t = useTranslations("common");
  const tShell = useTranslations("admin.shell");
  const { get: read, set } = useSearch();
  return (
    <label className={cn("block w-full sm:w-44", className)}>
      <span className="sr-only">{label}</span>
      <Select value={read(name)} onChange={(event) => set({ [name]: event.target.value })} aria-label={label}>
        <option value="">
          {/* L'espace avant les deux-points est une règle française : le gabarit vient donc des traductions. */}
          {tShell("filterAll", { label, all: t("all").toLowerCase() })}
        </option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>
    </label>
  );
}

/** Options d'un filtre de statut, libellées par les traductions partagées. */
export function useStatusOptions(kind: string, values: readonly string[]) {
  const t = useTranslations("status");
  return values.map((value) => {
    const key = `${kind}.${value}` as Parameters<typeof t>[0];
    return { value, label: t.has(key) ? t(key) : value };
  });
}

/** Micro-dollars (chaîne de l'API) vers la saisie « 12.50 » attendue par les schémas. */
export function microsToInput(micros: string | null | undefined): string {
  if (micros === null || micros === undefined || micros === "") return "";
  const value = BigInt(micros);
  const sign = value < 0n ? "-" : "";
  const absolute = value < 0n ? -value : value;
  const whole = absolute / 1_000_000n;
  const fraction = (absolute % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "").padEnd(2, "0");
  return `${sign}${whole}.${fraction}`;
}

/* --- Cellules ------------------------------------------------------------- */

export function personName(person: PersonLike | null | undefined): string {
  if (!person) return "—";
  const name = [person.profile?.firstName, person.profile?.lastName].filter(Boolean).join(" ").trim();
  return name || person.email;
}

/** Membre dans une cellule : nom, adresse, lien vers sa fiche. */
export function Person({ user, link = true }: { user: PersonLike | null | undefined; link?: boolean }) {
  if (!user) return <span className="text-muted">—</span>;
  const name = personName(user);
  return (
    <span className="flex min-w-0 flex-col">
      {link ? (
        <AdminLink href={`/users/${user.id}`} className="truncate font-medium" onClick={(event) => event.stopPropagation()}>
          {name}
        </AdminLink>
      ) : (
        <span className="truncate font-medium text-ink">{name}</span>
      )}
      {name !== user.email ? <span className="truncate text-xs text-muted">{user.email}</span> : null}
    </span>
  );
}

export function When({ value, style = "short", relativeTime }: { value: string | null | undefined; style?: "short" | "long" | "day" | "time"; relativeTime?: boolean }) {
  const locale = useLocale();
  if (!value) return <span className="text-muted">—</span>;
  return (
    <time dateTime={value} title={date(value, locale, "long")} className="tabular whitespace-nowrap">
      {relativeTime ? relative(value, locale) : date(value, locale, style)}
    </time>
  );
}

export function Mono({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("font-mono text-[13px] text-ink-2", className)}>{children}</span>;
}

/** Contenu brut (corps de notification, détails d'une alerte) : lisible, jamais interprété. */
export function Code({ value, className }: { value: unknown; className?: string }) {
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  return <pre className={cn("max-h-96 overflow-auto rounded-md border border-line bg-surface p-3 font-mono text-xs leading-relaxed text-ink-2", className)}>{text || "—"}</pre>;
}

/** Ligne d'une liste à filets : libellé, précision, action à droite. */
export function Row({ title, meta, children, className }: { title: ReactNode; meta?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <li className={cn("flex flex-col gap-2 border-b border-line py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-6", className)}>
      <div className="min-w-0">
        <div className="text-sm text-ink">{title}</div>
        {meta ? <div className="mt-0.5 text-[13px] text-muted">{meta}</div> : null}
      </div>
      {children ? <div className="flex shrink-0 flex-wrap items-center gap-2">{children}</div> : null}
    </li>
  );
}

export function Rows({ children, className }: { children: ReactNode; className?: string }) {
  return <ul className={cn("animate-fade border-t border-line", className)}>{children}</ul>;
}

/** Oui / non lisible sans couleur seule. */
export function YesNo({ value }: { value: boolean | null | undefined }) {
  const t = useTranslations("common");
  return <span className={value ? "text-ink" : "text-muted"}>{value ? t("yes") : t("no")}</span>;
}

/* --- Champs de formulaire ------------------------------------------------- */

interface FieldProps<T extends FieldValues, O> {
  form: UseFormReturn<T, unknown, O>;
  name: Path<T>;
  label: ReactNode;
  hint?: ReactNode;
  optional?: boolean;
  className?: string;
}

function useError<T extends FieldValues, O>(form: UseFormReturn<T, unknown, O>, name: Path<T>) {
  const translate = useFieldError();
  const found: unknown = get(form.formState.errors, name);
  // Une liste porte ses erreurs élément par élément : on montre la première.
  const error = (Array.isArray(found) ? found.find(Boolean) : found) as { message?: string } | undefined;
  return translate(error?.message);
}

export function TextField<T extends FieldValues, O>({ form, name, label, hint, optional, className, type = "text", placeholder, nullable }: FieldProps<T, O> & { type?: string; placeholder?: string; nullable?: boolean }) {
  const t = useTranslations("common");
  const error = useError(form, name);
  return (
    <Field label={label} hint={hint} error={error} optional={optional ? t("optional") : undefined} className={className}>
      {(props) => <Input type={type} placeholder={placeholder} {...props} {...form.register(name, nullable ? { setValueAs: (value: unknown) => (value === "" ? null : value) } : undefined)} />}
    </Field>
  );
}

export function AreaField<T extends FieldValues, O>({ form, name, label, hint, optional, className, rows = 4 }: FieldProps<T, O> & { rows?: number }) {
  const t = useTranslations("common");
  const error = useError(form, name);
  return (
    <Field label={label} hint={hint} error={error} optional={optional ? t("optional") : undefined} className={className}>
      {(props) => <Textarea rows={rows} {...props} {...form.register(name)} />}
    </Field>
  );
}

export function SelectField<T extends FieldValues, O>({
  form,
  name,
  label,
  hint,
  optional,
  className,
  options,
  empty,
}: FieldProps<T, O> & { options: { value: string; label: string }[]; empty?: string }) {
  const t = useTranslations("common");
  const error = useError(form, name);
  return (
    <Field label={label} hint={hint} error={error} optional={optional ? t("optional") : undefined} className={className}>
      {(props) => (
        <Select {...props} {...form.register(name, empty !== undefined ? { setValueAs: (value: unknown) => (value === "" ? null : value) } : undefined)}>
          {empty !== undefined ? <option value="">{empty}</option> : null}
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

export function CheckField<T extends FieldValues, O>({ form, name, label, hint, className }: Omit<FieldProps<T, O>, "optional">) {
  return (
    <label className={cn("flex items-start gap-2.5 text-sm text-ink", className)}>
      <Checkbox className="mt-0.5" {...form.register(name)} />
      <span>
        {label}
        {hint ? <span className="mt-0.5 block text-[13px] text-muted">{hint}</span> : null}
      </span>
    </label>
  );
}

/**
 * Liste de codes (pays, catégories) saisie en texte : « MG, FR ». Le texte
 * tapé est gardé tel quel pendant la frappe ; seule la valeur du formulaire
 * est découpée.
 */
export function ListField<T extends FieldValues, O>({ form, name, label, hint, optional, className, upper = true, multiline }: FieldProps<T, O> & { upper?: boolean; multiline?: boolean }) {
  const t = useTranslations("common");
  const error = useError(form, name);
  const { field } = useController({ control: form.control, name });
  const [text, setText] = useState(() => (Array.isArray(field.value) ? (field.value as string[]).join(multiline ? "\n" : ", ") : ""));
  const split = (value: string) =>
    value
      .split(multiline ? /\n/ : /[\s,;]+/)
      .map((part) => (upper ? part.trim().toUpperCase() : part.trim()))
      .filter(Boolean);
  return (
    <Field label={label} hint={hint} error={error} optional={optional ? t("optional") : undefined} className={className}>
      {(props) =>
        multiline ? (
          <Textarea
            rows={3}
            {...props}
            value={text}
            onBlur={field.onBlur}
            onChange={(event) => {
              setText(event.target.value);
              field.onChange(split(event.target.value));
            }}
          />
        ) : (
          <Input
            {...props}
            value={text}
            onBlur={field.onBlur}
            onChange={(event) => {
              setText(event.target.value);
              field.onChange(split(event.target.value));
            }}
          />
        )
      }
    </Field>
  );
}

function toLocalInput(value: unknown): string {
  if (typeof value !== "string" || !value) return "";
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

/**
 * Date et heure saisies dans le fuseau du navigateur, envoyées en ISO avec
 * décalage : c'est le format exigé par les schémas partagés.
 */
export function DateTimeField<T extends FieldValues, O>({ form, name, label, hint, optional, className, nullable }: FieldProps<T, O> & { nullable?: boolean }) {
  const t = useTranslations("common");
  const error = useError(form, name);
  const { field } = useController({ control: form.control, name });
  return (
    <Field label={label} hint={hint} error={error} optional={optional ? t("optional") : undefined} className={className}>
      {(props) => (
        <Input
          type="datetime-local"
          {...props}
          value={toLocalInput(field.value)}
          onBlur={field.onBlur}
          onChange={(event) => {
            const value = event.target.value;
            field.onChange(value ? new Date(value).toISOString() : nullable ? null : undefined);
          }}
        />
      )}
    </Field>
  );
}

/** Grille de formulaire : deux colonnes sur grand écran, une sur mobile. */
export function FormGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("grid gap-4 sm:grid-cols-2", className)}>{children}</div>;
}
