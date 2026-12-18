"use client";

import { Button, Dialog, DialogActions, DialogContent, Field, Input, Notice } from "@taskora/ui";
import { Download, FileArchive, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { PasswordInput } from "@/components/auth/parts";
import { ErrorState, RowsSkeleton, Status } from "@/components/app/data";
import { SettingsSection } from "@/components/member/settings";
import { useAccount } from "@/components/member/shell";
import { api } from "@/lib/api";
import type { DataRequests, PublicSettings } from "@/lib/api-types";
import { date } from "@/lib/format";
import { useAction, useApi } from "@/lib/hooks";

function Requests() {
  const t = useTranslations("member.settings.privacy");
  const locale = useLocale();
  const requests = useApi<DataRequests>("/users/me/data-requests");
  if (requests.error && !requests.data) return <ErrorState error={requests.error} onRetry={requests.reload} />;
  if (!requests.data) return <RowsSkeleton rows={2} />;
  if (!requests.data.length) return <p className="text-sm text-muted">{t("requests.empty")}</p>;
  return (
    <ul className="border-t border-line">
      {requests.data.map((request) => (
        <li key={request.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line py-3 text-sm">
          <span className="min-w-0 flex-1 text-ink">
            <Status kind="dataRequest" value={request.type} className="mr-2" />
            {date(request.createdAt, locale)}
          </span>
          <Status kind="dataRequestStatus" value={request.status} />
          {request.fileId && request.type === "EXPORT" ? (
            <a href={`/api/v1/files/${request.fileId}`} download className="inline-flex items-center gap-1.5 text-accent hover:underline">
              <Download className="size-4" aria-hidden="true" />
              {t("export.download")}
            </a>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function Deletion({ days }: { days: number }) {
  const t = useTranslations("member.settings.privacy.deletion");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const account = useAccount();
  const { run, pending } = useAction();
  const [open, setOpen] = useState(false);
  const [reauth, setReauth] = useState({ password: "", code: "" });
  const scheduled = account.data?.deletionScheduledAt;
  if (scheduled) return <Notice tone="danger">{t("scheduled", { date: date(scheduled, locale, "day") })}</Notice>;
  return (
    <div className="flex flex-col items-start gap-4">
      <p className="text-sm leading-relaxed text-ink-2">{t("body", { days })}</p>
      <Button variant="danger-outline" onClick={() => setOpen(true)}>
        <Trash2 />
        {t("submit")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title={t("confirmTitle")} description={t("body", { days })} closeLabel={tCommon("close")}>
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void run(() => api<{ scheduledAt: string }>("/users/me/deletion", { body: { password: reauth.password || undefined, code: reauth.code || undefined } })).then((result) => {
                // La session est fermée par l'API : on quitte l'espace membre.
                if (result) window.location.assign(`/${locale}`);
              });
            }}
          >
            {account.data?.hasPassword ? <Field label={t("password")}>{(props) => <PasswordInput autoComplete="current-password" value={reauth.password} onChange={(event) => setReauth({ ...reauth, password: event.target.value })} {...props} />}</Field> : null}
            {account.data?.mfaEnabled ? <Field label={t("code")}>{(props) => <Input inputMode="numeric" autoComplete="one-time-code" maxLength={20} value={reauth.code} onChange={(event) => setReauth({ ...reauth, code: event.target.value })} {...props} />}</Field> : null}
            <DialogActions>
              <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
                {tCommon("cancel")}
              </Button>
              <Button type="submit" variant="danger" pending={pending} disabled={!reauth.password && !reauth.code && (account.data?.hasPassword || account.data?.mfaEnabled)}>
                {t("submit")}
              </Button>
            </DialogActions>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function PrivacyPage() {
  const t = useTranslations("member.settings.privacy");
  const settings = useApi<PublicSettings>("/public/settings");
  const { run, pending } = useAction();
  const days = Number(settings.data?.values["privacy.deletionGraceDays"] ?? 30);
  return (
    <div>
      <p className="animate-rise mb-8 text-sm text-muted">{t("description")}</p>
      <SettingsSection title={t("export.title")} description={t("export.body")} index={0}>
        <div className="flex flex-col items-start gap-6">
          <Button variant="secondary" pending={pending} onClick={() => void run(() => api("/users/me/export", { method: "POST" }), { success: t("export.queued"), refresh: "/users/me/data-requests" })}>
            <FileArchive />
            {t("export.submit")}
          </Button>
          <div className="w-full">
            <h3 className="mb-2 text-sm font-semibold text-ink">{t("requests.title")}</h3>
            <Requests />
          </div>
        </div>
      </SettingsSection>
      <SettingsSection title={t("deletion.title")} index={1} className="border-b-0">
        <Deletion days={Number.isFinite(days) ? days : 30} />
      </SettingsSection>
    </div>
  );
}
