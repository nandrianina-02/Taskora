"use client";

import { useLocale, useTranslations } from "next-intl";
import { useCallback } from "react";
import type { Notifications } from "@/lib/api-types";
import { usd } from "@/lib/format";

export type NotificationItem = Notifications["items"][number];

/**
 * Texte d'une notification, composé ici à partir de son type et de ses
 * paramètres : la base ne stocke pas de phrase, la même notification se lit
 * donc dans la langue choisie au moment de la lecture (CDC 14, 17).
 */
export function useNotificationText() {
  const t = useTranslations("member.notifications.types");
  const locale = useLocale();
  return useCallback(
    (item: Pick<NotificationItem, "type" | "params">): string => {
      const raw = (item.params && typeof item.params === "object" && !Array.isArray(item.params) ? item.params : {}) as Record<string, unknown>;
      const text = (key: string) => {
        const value = raw[key];
        return typeof value === "string" || typeof value === "number" ? String(value) : "";
      };
      const amount = text("amount");
      const values = {
        name: text("name"),
        title: text("title"),
        amount: /^-?\d+$/.test(amount) ? usd(amount, locale) : amount,
        reference: text("reference"),
        reason: text("reason"),
        destination: text("destination"),
        device: text("device"),
        subject: text("subject"),
        payout: text("payout"),
        hours: text("hours"),
      };
      const key = (t.has(item.type as Parameters<typeof t>[0]) ? item.type : "OTHER") as Parameters<typeof t>[0];
      return t(key, values).trim();
    },
    [t, locale],
  );
}

/** Lien interne d'une notification (« /app/wallet ») ramené à la langue de l'écran. */
export function notificationHref(link: string | null, locale: string): string | null {
  if (!link || !link.startsWith("/") || link.startsWith("//")) return null;
  return `/${locale}${link}`;
}
