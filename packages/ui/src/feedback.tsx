import type { ComponentProps, ReactNode } from "react";
import { cn } from "./cn";

const tones = {
  neutral: "bg-sunken text-ink-2",
  info: "bg-accent-soft text-accent",
  success: "bg-gain-soft text-gain",
  warning: "bg-warn-soft text-warn",
  danger: "bg-danger-soft text-danger",
  violet: "bg-sunken text-violet",
  highlight: "bg-highlight-soft text-highlight",
} as const;
export type Tone = keyof typeof tones;

export function Badge({
  tone = "neutral",
  className,
  ...props
}: ComponentProps<"span"> & { tone?: Tone }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 select-none items-center gap-1 whitespace-nowrap rounded-sm px-2 text-xs font-medium [&_svg]:size-3.5",
        tones[tone],
        className,
      )}
      {...props}
    />
  );
}

export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      aria-hidden="true"
      className={cn("animate-pulse rounded-sm bg-sunken", className)}
      {...props}
    />
  );
}

/**
 * Message dans le flux, réservé à ce qui change ce que le membre peut faire :
 * erreur, blocage, avertissement de sécurité ou d'argent. Une explication
 * générale va dans une infobulle ou disparaît. Fond teinté léger, sans filet
 * latéral ni bordure.
 */
export function Notice({
  tone = "info",
  title,
  children,
  icon,
  className,
}: {
  tone?: Exclude<Tone, "neutral" | "violet" | "highlight">;
  title?: ReactNode;
  children?: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  const surface = {
    info: "bg-accent-soft",
    success: "bg-gain-soft",
    warning: "bg-warn-soft",
    danger: "bg-danger-soft",
  }[tone];
  // L'icône porte la couleur du ton : c'est elle qu'on lit en premier, avant le texte.
  const mark = {
    info: "text-accent",
    success: "text-gain",
    warning: "text-warn",
    danger: "text-danger",
  }[tone];
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn(
        "animate-fade flex gap-3 rounded-md px-4 py-3 text-sm",
        surface,
        className,
      )}
    >
      {icon ? (
        <span className={cn("mt-0.5 [&_svg]:size-4", mark)}>{icon}</span>
      ) : null}
      <div className="flex flex-col gap-1">
        {title ? <p className="font-medium text-ink">{title}</p> : null}
        {children ? <div className="text-ink-2">{children}</div> : null}
      </div>
    </div>
  );
}

/**
 * État vide : une phrase, éventuellement une action. Pas d'illustration :
 * l'icône, quand il y en a une, reste petite sur la ligne du titre.
 */
export function EmptyState({
  icon,
  title,
  children,
  action,
  className,
}: {
  icon?: ReactNode;
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "animate-fade flex flex-col items-start gap-2 border-y border-line py-8 [[data-card]_&]:border-y-0",
        className,
      )}
    >
      <p className="flex items-center gap-2 text-[15px] text-ink-2">
        {icon ? (
          <span className="shrink-0 text-muted [&_svg]:size-4">{icon}</span>
        ) : null}
        {title}
      </p>
      {children ? (
        <p className="max-w-prose text-sm text-muted">{children}</p>
      ) : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}
