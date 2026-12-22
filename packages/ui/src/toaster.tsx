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
          error: "!border-l-[3px] !border-l-danger",
          success: "!border-l-[3px] !border-l-gain",
          warning: "!border-l-[3px] !border-l-warn",
          info: "!border-l-[3px] !border-l-accent",
        },
      }}
    />
  );
}
