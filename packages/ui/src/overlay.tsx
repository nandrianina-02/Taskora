"use client";

import { Info, X } from "lucide-react";
import { Dialog as D, DropdownMenu as M, Switch as S, Tooltip as T } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "./cn";

export const Dialog = D.Root;
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;

/*
 * Trois présentations. « dialog » : boîte centrée, qui devient sous sm un
 * panneau ancré en bas, à portée du pouce. « drawer-left » et « drawer-right » :
 * tiroirs de navigation pleine hauteur, qui glissent depuis leur bord.
 * Chaque classe taskora-* porte l'animation d'entrée et de sortie (styles.css).
 */
const PLACEMENT = {
  dialog:
    "taskora-dialog fixed left-1/2 top-[8vh] max-h-[84vh] w-[calc(100vw-2rem)] -translate-x-1/2 rounded-lg border border-line max-sm:inset-x-0 max-sm:bottom-0 max-sm:top-auto max-sm:max-h-[90dvh] max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0 max-sm:pb-[env(safe-area-inset-bottom)]",
  "drawer-left": "taskora-drawer-left fixed inset-y-0 left-0 h-full w-[86vw] max-w-xs border-r border-line",
  "drawer-right": "taskora-drawer-right fixed inset-y-0 right-0 h-full w-full sm:max-w-sm sm:border-l sm:border-line",
} as const;

export function DialogContent({ className, children, title, description, closeLabel, wide, placement = "dialog", onOpenAutoFocus, ...props }: Omit<ComponentProps<typeof D.Content>, "title"> & { title: ReactNode; description?: ReactNode; closeLabel: string; wide?: boolean; placement?: keyof typeof PLACEMENT }) {
  return (
    <D.Portal>
      {/* Fond assombri et légèrement flou : la page reste devinée, l'attention va à la boîte. */}
      <D.Overlay className="animate-fade fixed inset-0 z-50 bg-night/45 backdrop-blur-[2px] data-[state=closed]:animate-fade-out" />
      <D.Content
        className={cn(
          "z-50 flex flex-col bg-card shadow-[0_12px_32px_-12px_rgb(11_21_51/0.35)] outline-none",
          PLACEMENT[placement],
          placement === "dialog" && (wide ? "max-w-3xl" : "max-w-lg"),
          className,
        )}
        // Le focus entre dans la boîte (et y reste) sans se poser sur le premier
        // champ : sur mobile, cela ouvrirait le clavier avant toute action.
        onOpenAutoFocus={(event) => {
          onOpenAutoFocus?.(event);
          if (event.defaultPrevented) return;
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus({ preventScroll: true });
        }}
        {...props}
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div className="flex flex-col gap-1">
            <D.Title className="font-display text-[17px] font-semibold text-ink">{title}</D.Title>
            {description ? <D.Description className="text-sm text-muted">{description}</D.Description> : <D.Description className="sr-only">{title}</D.Description>}
          </div>
          <D.Close className="-mr-1 rounded-sm p-1 text-muted transition-colors duration-(--motion-micro) hover:bg-surface hover:text-ink" aria-label={closeLabel}>
            <X className="size-4" />
          </D.Close>
        </div>
        <div className="overflow-y-auto px-5 py-5">{children}</div>
      </D.Content>
    </D.Portal>
  );
}

/** Pied de boîte de dialogue : actions alignées à droite, l'action principale en dernier. */
export function DialogActions({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("mt-6 flex flex-wrap justify-end gap-2", className)}>{children}</div>;
}

export const Menu = M.Root;
export const MenuTrigger = M.Trigger;

export function MenuContent({ className, align = "end", ...props }: ComponentProps<typeof M.Content>) {
  return (
    <M.Portal>
      <M.Content align={align} sideOffset={6} className={cn("animate-pop data-[state=closed]:animate-fade-out z-50 min-w-52 rounded-md border border-line bg-card py-1 shadow-[0_10px_28px_-12px_rgb(11_21_51/0.3)]", className)} {...props} />
    </M.Portal>
  );
}

export function MenuItem({ className, ...props }: ComponentProps<typeof M.Item>) {
  return <M.Item className={cn("flex cursor-pointer select-none items-center gap-2.5 px-3 py-2 text-sm text-ink-2 outline-none transition-colors duration-(--motion-micro) data-[highlighted]:bg-surface data-[highlighted]:text-ink [&_svg]:size-4 [&_svg]:text-muted", className)} {...props} />;
}

export function MenuLabel({ className, ...props }: ComponentProps<typeof M.Label>) {
  return <M.Label className={cn("px-3 py-2 text-xs text-muted", className)} {...props} />;
}

export function MenuSeparator() {
  return <M.Separator className="my-1 h-px bg-line" />;
}

export function Switch({ className, ...props }: ComponentProps<typeof S.Root>) {
  return (
    <S.Root className={cn("relative inline-flex h-5 w-9 shrink-0 items-center rounded-full bg-line-strong transition-colors data-[state=checked]:bg-accent disabled:opacity-50", className)} {...props}>
      <S.Thumb className="block size-4 translate-x-0.5 rounded-full bg-white shadow-sm transition-transform data-[state=checked]:translate-x-[18px]" />
    </S.Root>
  );
}

/**
 * Infobulle : le détail d'une mention courte, au survol ou au focus clavier.
 * Elle ne porte jamais une information indispensable pour agir.
 */
export function Tip({ content, children, side = "top" }: { content: ReactNode; children: ReactNode; side?: "top" | "bottom" | "left" | "right" }) {
  return (
    <T.Provider delayDuration={200}>
      <T.Root>
        <T.Trigger asChild>{children}</T.Trigger>
        <T.Portal>
          <T.Content side={side} sideOffset={6} collisionPadding={12} className="animate-fade data-[state=closed]:animate-fade-out z-50 max-w-xs rounded-md border border-line bg-card px-3 py-2 text-[13px] leading-relaxed text-ink-2 shadow-[0_10px_28px_-12px_rgb(11_21_51/0.3)]">
            {content}
          </T.Content>
        </T.Portal>
      </T.Root>
    </T.Provider>
  );
}

/** Pastille « i » qui ouvre une infobulle ; atteignable au clavier, nommée pour les lecteurs d'écran. */
export function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Tip content={children}>
      <button type="button" aria-label={label} className="inline-flex size-5 items-center justify-center rounded-full text-muted transition-colors hover:text-ink">
        <Info className="size-3.5" aria-hidden="true" />
      </button>
    </Tip>
  );
}
