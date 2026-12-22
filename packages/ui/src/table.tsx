import type { ComponentProps } from "react";
import { cn } from "./cn";

/**
 * Tableau à filets : pas de cadre autour, des lignes fines entre les rangées.
 * L'enveloppe est « relative » : sans cela, les éléments positionnés d'une
 * cellule (libellés masqués des boutons) se rattachent à un ancêtre hors de la
 * zone de défilement, échappent au découpage et élargissent toute la page.
 */
export function Table({ className, ...props }: ComponentProps<"table">) {
  return (
    <div className="relative w-full overflow-x-auto">
      <table className={cn("w-full border-collapse text-sm", className)} {...props} />
    </div>
  );
}
export function THead({ className, ...props }: ComponentProps<"thead">) {
  return <thead className={cn("border-b border-line-strong", className)} {...props} />;
}
export function TBody({ className, ...props }: ComponentProps<"tbody">) {
  return <tbody className={cn("[&>tr]:border-b [&>tr]:border-line", className)} {...props} />;
}
export function TR({ className, ...props }: ComponentProps<"tr">) {
  return <tr className={cn("animate-fade", className)} {...props} />;
}
export function TH({ className, ...props }: ComponentProps<"th">) {
  return <th className={cn("h-10 whitespace-nowrap px-3 text-left align-middle text-[13px] font-medium text-muted first:pl-0 last:pr-0", className)} {...props} />;
}
export function TD({ className, ...props }: ComponentProps<"td">) {
  return <td className={cn("px-3 py-3 align-middle first:pl-0 last:pr-0", className)} {...props} />;
}
