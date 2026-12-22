"use client";

import { Button, Field, Input } from "@taskora/ui";
import { Mail } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { ResendCode, useCooldown } from "@/components/member/settings";
import { PasswordInput } from "@/components/auth/parts";
import { api } from "@/lib/api";
import { useAction } from "@/lib/hooks";

/**
 * Preuve demandée avant une action sensible, dans l'ordre que l'API applique
 * (reauthenticate) : le code de double authentification s'il est actif, sinon
 * le mot de passe, sinon un code envoyé par e-mail. Ce dernier cas est celui
 * d'un compte ouvert par Google (CDC 4.5).
 */
export type ReauthKind = "mfa" | "password" | "email";

export function reauthKind(account: { mfaEnabled: boolean; hasPassword: boolean }): ReauthKind {
  if (account.mfaEnabled) return "mfa";
  return account.hasPassword ? "password" : "email";
}

export interface ReauthValue {
  password: string;
  code: string;
}

export function ReauthFields({
  kind,
  value,
  onChange,
  errors,
}: {
  kind: ReauthKind;
  value: ReauthValue;
  onChange: (value: ReauthValue) => void;
  errors?: { password?: string; code?: string };
}) {
  const t = useTranslations("member.reauth");
  if (kind === "password") {
    return (
      <Field label={t("password")} error={errors?.password}>
        {(props) => <PasswordInput autoComplete="current-password" value={value.password} onChange={(event) => onChange({ ...value, password: event.target.value })} {...props} />}
      </Field>
    );
  }
  const field = (
    <Field label={kind === "mfa" ? t("mfaCode") : t("emailCode")} hint={kind === "mfa" ? t("mfaHint") : undefined} error={errors?.code}>
      {(props) => <Input inputMode="numeric" autoComplete="one-time-code" maxLength={20} className="tabular" value={value.code} onChange={(event) => onChange({ ...value, code: event.target.value })} {...props} />}
    </Field>
  );
  if (kind === "mfa") return field;
  return <EmailCode field={field} />;
}

/**
 * Code envoyé par e-mail : le champ n'apparaît qu'après un envoi réussi, pour
 * ne pas demander un code que le membre n'a pas encore reçu. L'API limite le
 * nombre d'envois par heure ; le décompte évite d'atteindre cette limite.
 */
function EmailCode({ field }: { field: ReactNode }) {
  const t = useTranslations("member.reauth");
  const { attempt, pending } = useAction();
  const [sent, setSent] = useState(false);
  const [remaining, startCooldown] = useCooldown();
  const send = async () => {
    if (await attempt(() => api("/auth/reauth-code", { method: "POST" }))) {
      setSent(true);
      startCooldown();
    }
  };
  if (!sent) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-[13px] text-muted">{t("why")}</p>
        <Button type="button" size="sm" variant="secondary" pending={pending} onClick={() => void send()}>
          <Mail />
          {t("send")}
        </Button>
      </div>
    );
  }
  return (
    <div className="animate-fade flex flex-col gap-2">
      <p className="text-[13px] text-gain" aria-live="polite">
        {t("sent")}
      </p>
      {field}
      <div>
        <ResendCode remaining={remaining} pending={pending} onResend={() => void send()} />
      </div>
    </div>
  );
}
