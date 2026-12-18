import { cn } from "./cn";

/** Marque : trois filets de registre, le premier à la couleur d'accent. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-6", className)} aria-hidden="true">
      <rect x="3" y="5" width="18" height="3.2" rx="1.6" fill="var(--accent)" />
      <rect x="3" y="10.4" width="11.2" height="3.2" rx="1.6" fill="currentColor" />
      <rect x="3" y="15.8" width="6.8" height="3.2" rx="1.6" fill="var(--violet)" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-display text-[19px] font-bold tracking-[-0.03em]", className)}>
      <LogoMark />
      <span>taskora</span>
    </span>
  );
}
