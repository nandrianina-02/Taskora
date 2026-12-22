"use client";

import { Button, cn } from "@taskora/ui";
import { RotateCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState, type ReactNode } from "react";

/**
 * Rubrique de paramètres : intitulé et explication à gauche, réglage à droite,
 * séparées par un filet. Une page de réglages se parcourt de haut en bas sans
 * empiler de cartes.
 */
export function SettingsSection({
  title,
  description,
  children,
  className,
  index = 0,
}: {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
  index?: number;
}) {
  const delay = [
    "",
    "stagger-1",
    "stagger-2",
    "stagger-3",
    "stagger-4",
    "stagger-5",
    "stagger-6",
  ][Math.min(index, 6)];
  return (
    <section
      className={cn(
        "animate-rise grid gap-6 border-b border-line py-8 first:pt-0 xl:grid-cols-[220px_minmax(0,1fr)] xl:gap-10",
        delay,
        className,
      )}
    >
      <div>
        <h2 className="font-sans text-[15px] font-semibold tracking-normal text-ink">
          {title}
        </h2>
        {description ? (
          <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
            {description}
          </p>
        ) : null}
      </div>
      <div className="min-w-0 max-w-xl">{children}</div>
    </section>
  );
}

/**
 * Réglage replié : on montre la valeur actuelle et une action. Les champs
 * n'apparaissent qu'au clic, sans prendre le focus : rien ne réclame une
 * saisie tant que le membre n'a pas commencé.
 */
export function EditableBlock({
  summary,
  action,
  icon,
  variant = "secondary",
  open,
  onOpenChange,
  children,
}: {
  summary: ReactNode;
  action: ReactNode;
  icon?: ReactNode;
  variant?: "secondary" | "danger-outline" | "primary";
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  if (open) return <div className="animate-fade">{children}</div>;
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 text-sm text-ink-2">{summary}</div>
      <Button type="button" size="sm" variant={variant} onClick={() => onOpenChange(true)}>
        {icon}
        {action}
      </Button>
    </div>
  );
}

/** Annuler à gauche, action principale à droite ; les deux bloqués pendant la requête. */
export function FormActions({ onCancel, submit, pending, disabled, danger }: { onCancel: () => void; submit: ReactNode; pending?: boolean; disabled?: boolean; danger?: boolean }) {
  const t = useTranslations("common");
  return (
    <div className="flex flex-wrap items-center gap-2 pt-1">
      <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>
        {t("cancel")}
      </Button>
      <Button type="submit" variant={danger ? "danger" : "primary"} pending={pending} disabled={disabled}>
        {submit}
      </Button>
    </div>
  );
}

/** Décompte avant de pouvoir renvoyer un code : évite les envois en rafale que l'API refuserait. */
export function useCooldown(seconds = 60): [number, () => void] {
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (until <= now) return;
    const timer = window.setTimeout(() => setNow(Date.now()), 1000);
    return () => window.clearTimeout(timer);
  }, [until, now]);
  const start = useCallback(() => {
    const at = Date.now();
    setNow(at);
    setUntil(at + seconds * 1000);
  }, [seconds]);
  return [Math.max(0, Math.ceil((until - now) / 1000)), start];
}

/** Lien de renvoi d'un code, désactivé pendant le décompte. */
export function ResendCode({ remaining, pending, onResend }: { remaining: number; pending?: boolean; onResend: () => void }) {
  const t = useTranslations("member.reauth");
  return (
    <Button type="button" variant="link" size="sm" disabled={remaining > 0 || pending} onClick={onResend}>
      <RotateCw />
      {remaining > 0 ? t("resendIn", { seconds: remaining }) : t("resend")}
    </Button>
  );
}
