"use client";

import { Button, Checkbox, cn, stagger } from "@taskora/ui";
import { Bell, BellOff, BellRing, CheckCheck, ChevronRight } from "lucide-react";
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
  const { run, pending } = useAction();
  const data = list.data;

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
            {data?.unread ? (
              <Button variant="secondary" size="sm" pending={pending} onClick={() => void run(() => api("/notifications/read-all", { method: "POST" }), { refresh: "/notifications" })}>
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
          <ul className="border-t border-line">
            {data.items.map((item, index) => {
              const href = notificationHref(item.link, locale);
              return (
                <li key={item.id} className={cn("animate-fade border-b border-line", stagger(index))}>
                  <button type="button" onClick={() => void open(item)} className="group flex w-full items-start gap-4 py-4 text-left hover:bg-surface sm:px-2">
                    <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", item.readAt ? "bg-transparent" : "bg-accent")} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className={cn("block text-[15px]", item.readAt ? "text-ink-2" : "font-medium text-ink")}>{text(item)}</span>
                      <span className="mt-0.5 block text-[13px] text-muted">{relative(item.createdAt, locale)}</span>
                    </span>
                    {href ? <ChevronRight className="mt-1 size-4 shrink-0 text-muted" aria-label={t("open")} /> : null}
                  </button>
                </li>
              );
            })}
          </ul>
          <Pagination page={data.page} perPage={data.perPage} total={data.total} onPage={(next) => set({ page: next }, { keepPage: true })} />
        </div>
      )}
    </>
  );
}
