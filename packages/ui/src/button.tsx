import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "./cn";
import { Spinner } from "./loader";

// Une flèche vers la droite avance d'un cran au survol : le bouton annonce qu'il mène quelque part.
export const buttonStyles = cva(
  "inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap rounded-md font-medium transition-[background-color,border-color,color,transform] duration-(--motion-control) active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50 aria-busy:cursor-progress [&_svg]:size-4 [&_svg]:shrink-0 [&_.lucide-arrow-right]:transition-transform [&_.lucide-arrow-right]:duration-(--motion-control) hover:[&_.lucide-arrow-right]:translate-x-0.5",
  {
    variants: {
      variant: {
        primary: "bg-accent-solid font-semibold text-accent-ink hover:bg-accent-solid-hover",
        secondary: "border border-line-strong bg-field text-ink hover:border-ink-2/40 hover:bg-surface",
        ghost: "text-ink-2 hover:bg-surface hover:text-ink",
        danger: "bg-danger text-white hover:opacity-90",
        "danger-outline": "border border-line-strong text-danger hover:bg-danger-soft",
        link: "h-auto px-0 text-accent underline-offset-4 hover:underline",
        night: "bg-night-ink text-night hover:bg-white",
      },
      size: {
        sm: "h-8 px-3 text-[13px]",
        md: "h-10 px-4 text-sm",
        lg: "h-12 px-5 text-[15px]",
        icon: "size-9",
      },
    },
    compoundVariants: [{ variant: "link", className: "h-auto px-0" }],
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export type ButtonProps = ComponentProps<"button"> &
  VariantProps<typeof buttonStyles> & {
    asChild?: boolean;
    /** Montre une roue et bloque le bouton le temps d'une requête. */
    pending?: boolean;
  };

export function Button({ className, variant, size, asChild, pending, disabled, children, ...props }: ButtonProps) {
  // Avec asChild, le Slot exige un enfant unique : pas de roue dans ce cas.
  if (asChild) {
    return (
      <Slot.Root className={cn(buttonStyles({ variant, size }), className)} {...props}>
        {children}
      </Slot.Root>
    );
  }
  return (
    <button className={cn(buttonStyles({ variant, size }), className)} disabled={disabled ?? pending} aria-busy={pending || undefined} {...props}>
      {pending ? <Spinner /> : null}
      {children}
    </button>
  );
}
