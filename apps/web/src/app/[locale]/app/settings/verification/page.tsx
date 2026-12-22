"use client";

import { Badge, Button, Input, cn, stagger } from "@taskora/ui";
import { phoneOtpSchema } from "@taskora/validation";
import { Check, Fingerprint, Mail, ShieldCheck, Smartphone, type LucideIcon } from "lucide-react";
import NextLink from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { ErrorState, RowsSkeleton } from "@/components/app/data";
import { ResendCode, useCooldown } from "@/components/member/settings";
import { useAccount } from "@/components/member/shell";
import { api } from "@/lib/api";
import type { Account } from "@/lib/api-types";
import { useAction } from "@/lib/hooks";

function Step({ icon: Icon, title, done, pending, index, children }: { icon: LucideIcon; title: string; done: boolean; pending?: boolean; index: number; children?: ReactNode }) {
  const t = useTranslations("member.settings.verification");
  const tStatus = useTranslations("status.verification");
  return (
    <li className={cn("animate-rise flex gap-4 border-b border-line py-6", stagger(index))}>
      <Icon className={cn("mt-0.5 size-5 shrink-0", done ? "text-gain" : "text-ink-2")} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-sans text-[15px] font-semibold tracking-normal text-ink">{title}</h2>
          {done ? (
            <Badge tone="success">
              <Check />
              {t("done")}
            </Badge>
          ) : pending ? (
            <Badge tone="warning">{tStatus("PENDING")}</Badge>
          ) : (
            <Badge>{t("todo")}</Badge>
          )}
        </div>
        {children ? <div className="mt-3 text-sm text-ink-2">{children}</div> : null}
      </div>
    </li>
  );
}

function PhoneStep({ account }: { account: Account }) {
  const t = useTranslations("member.settings.verification");
  const locale = useLocale();
  const { run, attempt, pending } = useAction();
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [remaining, startCooldown] = useCooldown();
  const send = () =>
    void attempt(() => api("/users/me/phone/code", { method: "POST" }), { success: t("codeSent") }).then((ok) => {
      if (!ok) return;
      setSent(true);
      startCooldown();
    });
  if (!account.phone) {
    return (
      <NextLink href={`/${locale}/app/settings`} className="text-accent hover:underline">
        {t("phoneMissing")}
      </NextLink>
    );
  }
  if (!account.smsAvailable) return <p>{t("smsOff")}</p>;
  return (
    <div className="flex flex-col gap-3">
      <p className="font-mono text-ink">{account.phone}</p>
      {!sent ? (
        <div>
          <Button
            variant="secondary"
            size="sm"
            pending={pending}
            onClick={send}
          >
            {t("sendCode")}
          </Button>
        </div>
      ) : (
        <form
          className="animate-fade flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (phoneOtpSchema.safeParse({ code }).success) void run(() => api("/users/me/phone/confirm", { body: { code } }), { refresh: "/users/me" });
          }}
        >
          <label className="flex flex-col gap-1 text-[13px] text-muted">
            {t("code")}
            <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))} className="tabular w-36" />
          </label>
          <Button type="submit" size="sm" pending={pending} disabled={code.length !== 6}>
            {t("confirm")}
          </Button>
          <div className="basis-full">
            <ResendCode remaining={remaining} pending={pending} onResend={send} />
          </div>
        </form>
      )}
    </div>
  );
}

function IdentityStep({ account, pendingCheck }: { account: Account; pendingCheck: boolean }) {
  const t = useTranslations("member.settings.verification");
  const { run, pending } = useAction();
  if (pendingCheck) return <p>{t("identityPending")}</p>;
  if (!account.identityAvailable) return <p>{t("identityOff")}</p>;
  return (
    <div className="flex flex-col items-start gap-3">
      <p>{t("identityBody")}</p>
      <Button
        size="sm"
        pending={pending}
        onClick={() =>
          void run(() => api<{ url: string }>("/users/me/identity", { method: "POST" })).then((result) => {
            // Le parcours se déroule chez le prestataire, qui renvoie ensuite vers Taskora.
            if (result?.url) window.location.assign(result.url);
          })
        }
      >
        <Fingerprint />
        {t("identityStart")}
      </Button>
    </div>
  );
}

export default function VerificationPage() {
  const t = useTranslations("member.settings.verification");
  const tBanners = useTranslations("member.banners");
  const { run, pending } = useAction();
  const account = useAccount();
  const data = account.data;
  if (account.error && !data) return <ErrorState error={account.error} onRetry={account.reload} />;
  if (!data) return <RowsSkeleton rows={4} />;
  const level = data.verificationLevel;
  const latest = (type: string) => data.verifications.find((item) => item.type === type);
  const identity = latest("IDENTITY");
  const levelKey = String(Math.min(Math.max(level, 0), 4)) as "0" | "1" | "2" | "3" | "4";

  return (
    <div className="max-w-3xl">
      <div className="animate-rise mb-2 flex flex-wrap items-baseline justify-between gap-3">
        <p className="text-sm text-muted">{t("description")}</p>
        <p className="text-sm font-medium text-ink">{t("level", { level: `${level} · ${t(`levels.${levelKey}`)}` })}</p>
      </div>
      <ol className="border-t border-line">
        <Step icon={Mail} title={t("email")} done={data.emailVerified} index={0}>
          {data.emailVerified ? (
            <p className="text-ink">{data.email}</p>
          ) : (
            <Button variant="secondary" size="sm" pending={pending} onClick={() => void run(() => api("/auth/resend-verification", { body: { email: data.email } }), { success: tBanners("resent") })}>
              {t("resend")}
            </Button>
          )}
        </Step>
        <Step icon={Smartphone} title={t("phone")} done={data.phoneVerified} index={1}>
          {data.phoneVerified ? <p className="font-mono text-ink">{data.phone}</p> : <PhoneStep account={data} />}
        </Step>
        <Step icon={Fingerprint} title={t("identity")} done={level >= 3} pending={identity?.status === "PENDING"} index={2}>
          {level >= 3 ? null : (
            <>
              {identity?.status === "REJECTED" && identity.reason ? <p className="mb-3 text-danger">{identity.reason}</p> : null}
              <IdentityStep account={data} pendingCheck={identity?.status === "PENDING"} />
            </>
          )}
        </Step>
        <Step icon={ShieldCheck} title={t("account")} done={level >= 4} index={3}>
          {level >= 4 ? null : <p>{t("accountBody")}</p>}
        </Step>
      </ol>
    </div>
  );
}
