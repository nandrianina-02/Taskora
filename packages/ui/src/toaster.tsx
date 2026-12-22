"use client";

import { Toaster as Sonner } from "sonner";

export { toast } from "sonner";

/** Notifications passagères, en bas à droite, aux couleurs des jetons. */
export function Toaster({ theme }: { theme?: "light" | "dark" | "system" }) {
  return (
    <Sonner
      theme={theme ?? "system"}
      position="bottom-right"
      duration={4500}
      toastOptions={{
        classNames: {
          toast: "!rounded-md !border !border-line !bg-card !text-ink !shadow-[0_10px_28px_-12px_rgb(11_21_51/0.3)] !font-sans",
          description: "!text-muted",
          // Le ton se lit sur l'icône, pas sur un filet latéral.
          error: "[&_[data-icon]]:!text-danger",
          success: "[&_[data-icon]]:!text-gain",
          warning: "[&_[data-icon]]:!text-warn",
          info: "[&_[data-icon]]:!text-accent",
        },
      }}
    />
  );
}
