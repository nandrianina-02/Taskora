"use client";

import { Button, Checkbox, cn, stagger } from "@taskora/ui";
import { NOTIFICATION_TYPES } from "@taskora/shared";
import { Banknote, Bell, BellOff, BellRing, CheckCheck, ChevronRight, Coins, Compass, LifeBuoy, ShieldCheck, UserPlus, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { PageHeader } from "@/components/app/page";
import { Empty, ErrorState, Pagination, RowsSkeleton } from "@/components/app/data";
import { notificationHref, useNotificationText, type NotificationItem } from "@/components/member/notifications";
import { api } from "@/lib/api";
import type { Notifications, PublicSettings } from "@/lib/api-types";
import { useMounted } from "@/lib/client";
import { relative } from "@/lib/format";
import { invalidate, useAction, useApi } from "@/lib/hooks";
import { useSearch } from "@/lib/search";

/** Repère de chaque famille d'avis : il dit de quoi parle l'avis avant qu'on le lise. */
const GROUP_MARK: Record<string, { icon: LucideIcon; tone: string }> = {
  missions: { icon: Compass, tone: "bg-accent-soft text-accent" },
  rewards: { icon: Coins, tone: "bg-gain-soft text-gain" },
  withdrawals: { icon: Banknote, tone: "bg-highlight-soft text-highlight" },
  security: { icon: ShieldCheck, tone: "bg-sunken text-ink-2" },
  support: { icon: LifeBuoy, tone: "bg-sunken text-ink-2" },
  referrals: { icon: UserPlus, tone: "bg-violet/12 text-violet" },
};

/** Jour de rattachement d'un avis : aujourd'hui, hier ou plus ancien, dans le fuseau du navigateur. */
function dayOf(at: string | Date): "today" | "yesterday" | "earlier" {
  const day = new Date(at);
  const today = new Date();
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((start(today) - start(day)) / 86_400_000);
  return diff <= 0 ? "today" : diff === 1 ? "yesterday" : "earlier";
}

function keyBytes(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const binary = window.atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function registration(): Promise<ServiceWorkerRegistration> {
  // En production, le service worker est déjà installé par la coque ; ailleurs on l'installe à la demande.
  return (await navigator.serviceWorker.getRegistration("/")) ?? (await navigator.serviceWorker.register("/sw.js", { scope: "/" }));
}

/** Abonnement de cet appareil aux notifications push (CDC 14.3). */
function PushSettings() {
  const t = useTranslations("member.notifications.push");
  const settings = useApi<PublicSettings>("/public/settings");
  const { run, pending } = useAction();
  const mounted = useMounted();
  // Ce que le navigateur permet se lit directement ; seul l'abonnement existant demande une lecture asynchrone.
  const supported = mounted && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const blocked = supported && Notification.permission === "denied";
  const [subscribed, setSubscribed] = useState<boolean | null>(null);
  const [refused, setRefused] = useState(false);
  const state = !mounted || (supported && !blocked && subscribed === null) ? "loading" : !supported ? "unsupported" : blocked || refused ? "denied" : subscribed ? "on" : "off";
  const setState = (next: "denied" | "on" | "off") => {
    if (next === "denied") setRefused(true);
    else setSubscribed(next === "on");
  };
  const pushKey = settings.data?.pushKey ?? null;

  useEffect(() => {
    if (!supported) return;
    void navigator.serviceWorker
      .getRegistration("/")
      .then((found) => found?.pushManager.getSubscription())
      .then(
        (subscription) => setSubscribed(Boolean(subscription)),
        () => setSubscribed(false),
      );
  }, [supported]);

  const enable = () =>
    run(
      async () => {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          setState(permission === "denied" ? "denied" : "off");
          return;
        }
        const worker = await registration();
        await navigator.serviceWorker.ready;
        const subscription = await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(pushKey!) });
        const json = subscription.toJSON();
        await api("/notifications/push", { body: { endpoint: json.endpoint, keys: json.keys } });
        setState("on");
      },
      { success: t("enabled") },
    );

  const disable = () =>
    run(
      async () => {
        const worker = await navigator.serviceWorker.getRegistration("/");
        const subscription = await worker?.pushManager.getSubscription();
        if (subscription) {
          await api("/notifications/push", { method: "DELETE", body: { endpoint: subscription.endpoint } });
          await subscription.unsubscribe();
        }
        setState("off");
      },
      { success: t("disabled") },
    );

  const message =
    settings.data && !pushKey ? t("unavailable") : state === "unsupported" ? t("unsupported") : state === "denied" ? t("denied") : t("body");
  const usable = Boolean(pushKey) && (state === "on" || state === "off");

  return (
    <section className="animate-rise stagger-1 mb-10 flex flex-wrap items-center gap-4 border-y border-line py-5">
      {state === "on" ? <BellRing className="size-5 text-accent" aria-hidden="true" /> : <BellOff className="size-5 text-muted" aria-hidden="true" />}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-ink">{t("title")}</p>
        <p className="text-[13px] text-muted">{message}</p>
      </div>
      {usable ? (
        state === "on" ? (
          <Button variant="secondary" size="sm" pending={pending} onClick={() => void disable()}>
            {t("disable")}
          </Button>
        ) : (
          <Button size="sm" pending={pending} onClick={() => void enable()}>
            {t("enable")}
          </Button>
        )
      ) : null}
    </section>
  );
}

export default function NotificationsPage() {
  const t = useTranslations("member.notifications");
  const locale = useLocale();
  const router = useRouter();
  const text = useNotificationText();
  const { page, get, set } = useSearch();
  const unreadOnly = get("unread") === "true";
  const list = useApi<Notifications>(`/notifications?page=${page}&perPage=20${unreadOnly ? "&unread=true" : ""}`, { keep: true });
  const { attempt, pending } = useAction();
  const data = list.data;
  const reload = list.reload;
  /*
   * « Tout marquer comme lu » agit tout de suite à l'écran : les points
   * s'éteignent avant la réponse du serveur, et se rallument si elle échoue.
   * On retient l'instant du clic plutôt qu'un simple drapeau, pour qu'un avis
   * arrivé ensuite reste bien signalé comme non lu.
   */
  const [readBefore, setReadBefore] = useState<number | null>(null);
  const isRead = (item: NotificationItem) => Boolean(item.readAt) || (readBefore !== null && new Date(item.createdAt).getTime() <= readBefore);
  const markAll = async () => {
    setReadBefore(Date.now());
    if (!(await attempt(() => api("/notifications/read-all", { method: "POST" }), { refresh: "/notifications" }))) setReadBefore(null);
  };

  // Sur la première page, les avis qui arrivent pendant la visite s'ajoutent en tête, au rythme du compteur de la cloche.
  useEffect(() => {
    if (page !== 1) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") reload();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [page, reload]);

  const open = async (item: NotificationItem) => {
    if (!item.readAt) {
      // Marquer comme lu ne doit pas empêcher d'ouvrir le lien si l'API tarde.
      await api(`/notifications/${item.id}/read`, { method: "PATCH" }).catch(() => undefined);
      invalidate("/notifications");
    }
    const href = notificationHref(item.link, locale);
    if (href) router.push(href);
  };

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <>
            <label className="flex items-center gap-2 text-sm text-ink-2">
              <Checkbox checked={unreadOnly} onChange={(event) => set({ unread: event.target.checked ? "true" : null })} />
              {t("unreadOnly")}
            </label>
            {data?.unread && readBefore === null ? (
              <Button variant="secondary" size="sm" pending={pending} onClick={() => void markAll()}>
                <CheckCheck />
                {t("markAll")}
              </Button>
            ) : null}
          </>
        }
      />
      <PushSettings />
      {list.error && !data ? (
        <ErrorState error={list.error} onRetry={list.reload} />
      ) : !data ? (
        <RowsSkeleton rows={6} />
      ) : !data.items.length ? (
        <Empty icon={<Bell />} title={t("empty")} />
      ) : (
        <div className={cn("transition-opacity", list.stale && "opacity-50")}>
          {/* Groupés par jour : on voit d'un coup ce qui est nouveau. */}
          {(["today", "yesterday", "earlier"] as const).map((day) => {
            const items = data.items.filter((item) => dayOf(item.createdAt) === day);
            if (!items.length) return null;
            return (
              <section key={day} className="mb-6">
                <h2 className="mb-2 font-sans text-sm font-semibold tracking-normal text-ink-2">{t(`days.${day}`)}</h2>
                <ul className="border-t border-line">
                  {items.map((item, index) => {
                    const href = notificationHref(item.link, locale);
                    const mark = GROUP_MARK[NOTIFICATION_TYPES[item.type as keyof typeof NOTIFICATION_TYPES] ?? ""] ?? { icon: Bell, tone: "bg-sunken text-ink-2" };
                    const Icon = mark.icon;
                    const read = isRead(item);
                    return (
                      <li key={item.id} className={cn("animate-fade border-b border-line", stagger(Math.min(index, 6)))}>
                        <button type="button" onClick={() => void open(item)} className="group flex w-full items-start gap-4 py-4 text-left transition-colors duration-(--motion-micro) hover:bg-surface sm:px-2">
                          <span className={cn("relative mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full", mark.tone)}>
                            <Icon className="size-4" aria-hidden="true" />
                            {/* Toujours présent : à la lecture, le point s'éteint au lieu de disparaître d'un coup. */}
                            <span className={cn("absolute -right-0.5 -top-0.5 size-2.5 rounded-full border-2 border-canvas bg-accent transition-[transform,opacity] duration-(--motion-control) ease-(--ease-out-soft)", read ? "scale-0 opacity-0" : "scale-100 opacity-100")} aria-hidden="true" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className={cn("block text-[15px] transition-colors duration-(--motion-control)", read ? "text-ink-2" : "font-medium text-ink")}>{text(item)}</span>
                            {read ? null : <span className="sr-only">{t("unread")}</span>}
                            <span className="mt-0.5 block text-[13px] text-muted">{relative(item.createdAt, locale)}</span>
                          </span>
                          {href ? <ChevronRight className="mt-2 size-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5" aria-label={t("open")} /> : null}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
          <Pagination page={data.page} perPage={data.perPage} total={data.total} onPage={(next) => set({ page: next }, { keepPage: true })} />
        </div>
      )}
    </>
  );
}
