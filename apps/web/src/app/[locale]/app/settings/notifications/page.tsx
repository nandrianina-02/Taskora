"use client";

import { Button, Switch } from "@taskora/ui";
import { Lock } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { ErrorState, RowsSkeleton } from "@/components/app/data";
import { api } from "@/lib/api";
import type { Preferences } from "@/lib/api-types";
import { useAction, useApi } from "@/lib/hooks";

type Channel = "inApp" | "email" | "push";
const CHANNELS: Channel[] = ["inApp", "email", "push"];

function Grid({ initial }: { initial: Preferences }) {
  const t = useTranslations("member.settings.notifications");
  const tCommon = useTranslations("common");
  const { run, pending } = useAction();
  const [rows, setRows] = useState(initial);
  const dirty = JSON.stringify(rows) !== JSON.stringify(initial);
  const toggle = (group: string, channel: Channel, value: boolean) => setRows((current) => current.map((row) => (row.group === group ? { ...row, [channel]: value } : row)));

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void run(() => api("/users/me/preferences", { method: "PUT", body: { preferences: rows.map(({ group, inApp, email, push }) => ({ group, inApp, email, push })) } }), { success: tCommon("saved"), refresh: "/users/me/preferences" });
      }}
    >
      <table className="animate-rise w-full max-w-3xl text-sm">
        <thead>
          <tr className="border-b border-line-strong text-left text-[13px] text-muted">
            <th className="py-2.5 font-medium">{t("group")}</th>
            {CHANNELS.map((channel) => (
              <th key={channel} className="w-28 py-2.5 text-center font-medium">
                {t(channel)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const label = t.has(`groups.${row.group}` as Parameters<typeof t>[0]) ? t(`groups.${row.group}` as Parameters<typeof t>[0]) : row.group;
            return (
              <tr key={row.group} className="border-b border-line">
                <th scope="row" className="py-3.5 text-left font-normal text-ink">
                  <span className="flex items-center gap-2">
                    {label}
                    {row.mandatory ? <Lock className="size-3.5 text-muted" aria-label={t("mandatory")} /> : null}
                  </span>
                </th>
                {CHANNELS.map((channel) => {
                  // Les alertes de sécurité et de retrait restent toujours visibles dans l'application (CDC 14.4).
                  const locked = row.mandatory && channel === "inApp";
                  return (
                    <td key={channel} className="py-3.5 text-center">
                      <Switch checked={locked ? true : row[channel]} disabled={locked} onCheckedChange={(value) => toggle(row.group, channel, value)} aria-label={`${label} · ${t(channel)}`} />
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-4 flex items-center gap-2 text-[13px] text-muted">
        <Lock className="size-3.5" aria-hidden="true" />
        {t("mandatory")}
      </p>
      <Button type="submit" className="mt-6" pending={pending} disabled={!dirty}>
        {t("save")}
      </Button>
    </form>
  );
}

export default function NotificationSettingsPage() {
  const t = useTranslations("member.settings.notifications");
  const preferences = useApi<Preferences>("/users/me/preferences");
  return (
    <>
      <p className="animate-rise mb-6 text-sm text-muted">{t("description")}</p>
      {preferences.error && !preferences.data ? <ErrorState error={preferences.error} onRetry={preferences.reload} /> : !preferences.data ? <RowsSkeleton rows={6} /> : <Grid key={JSON.stringify(preferences.data)} initial={preferences.data} />}
    </>
  );
}
