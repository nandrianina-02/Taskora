"use client";

import { Badge, Button, Dialog, DialogActions, DialogContent, Field, Input, Notice, cn, toast } from "@taskora/ui";
import { mfaEnableSchema, passwordSchema, z } from "@taskora/validation";
import { Ban, Check, ChevronDown, Circle, Copy, Download, KeyRound, LogOut, Mail, Monitor, ShieldOff } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import QRCode from "qrcode";
import { useEffect, useState, type FormEvent } from "react";
import { PasswordInput } from "@/components/auth/parts";
import { ConfirmAction } from "@/components/app/confirm";
import { ErrorState, Pagination, RowsSkeleton } from "@/components/app/data";
import { EditableBlock, FormActions, ResendCode, SettingsSection, useCooldown } from "@/components/member/settings";
import { useAccount } from "@/components/member/shell";
import { api, ApiError } from "@/lib/api";
import type { Account, Devices, MfaEnabled, MfaSetup, SecurityLog, Sessions } from "@/lib/api-types";
import { countryLabel, date, relative } from "@/lib/format";
import { applyServerErrors, useFieldError, useZodForm } from "@/lib/forms";
import { invalidate, useAction, useApi, useErrorText } from "@/lib/hooks";
import { useSearch } from "@/lib/search";
import { ReauthFields } from "@/components/member/reauth";

type PasswordStep = "idle" | "send" | "code" | "new";

const newPasswordSchema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((values) => values.password === values.confirm, { path: ["confirm"], message: "passwordMismatch" });

/** Règles affichées pendant la saisie ; elles reprennent celles que l'API applique (passwordSchema). */
function PasswordRules({ value }: { value: string }) {
  const t = useTranslations("member.settings.security.password.rules");
  const rules = [
    { key: "length", ok: value.length >= 12 },
    { key: "variety", ok: new Set(value).size >= 5 },
    { key: "common", ok: value.length > 0 && passwordSchema.safeParse(value).success },
  ] as const;
  return (
    <ul className="flex flex-col gap-1.5 text-[13px]" aria-label={t("title")}>
      {rules.map((rule) => (
        <li key={rule.key} className={cn("flex items-center gap-2 transition-colors duration-150", rule.ok ? "text-gain" : "text-muted")}>
          {rule.ok ? <Check className="size-3.5 shrink-0" aria-hidden="true" /> : <Circle className="size-3.5 shrink-0" aria-hidden="true" />}
          {t(rule.key)}
          <span className="sr-only">{rule.ok ? t("met") : t("unmet")}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Changement de mot de passe en étapes : rien n'est demandé avant le clic, le
 * champ du code n'apparaît qu'après un envoi réussi, et le nouveau mot de
 * passe qu'après la vérification du code par l'API.
 */
function PasswordSection({ account }: { account: Account }) {
  const t = useTranslations("member.settings.security.password");
  const fieldError = useFieldError();
  const errorText = useErrorText();
  const { attempt, run, fail, pending } = useAction();
  const [step, setStep] = useState<PasswordStep>("idle");
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [remaining, startCooldown] = useCooldown();
  const form = useZodForm(newPasswordSchema, { password: "", confirm: "" });
  const { errors } = form.formState;

  const close = () => {
    setStep("idle");
    setCode("");
    setCodeError(null);
    setNotice(null);
    form.reset();
  };
  const send = async () => {
    if (await attempt(() => api("/auth/password/code", { method: "POST" }))) {
      setStep("code");
      setCodeError(null);
      setNotice(null);
      startCooldown();
    }
  };
  const verify = async (event: FormEvent) => {
    event.preventDefault();
    const clean = code.replace(/\s/g, "");
    if (!/^\d{6}$/.test(clean)) {
      setCodeError(fieldError("code") ?? null);
      return;
    }
    try {
      await run(() => api("/auth/password/verify", { body: { code: clean } }), { quiet: true });
      setStep("new");
    } catch (error) {
      // Le code reste à corriger sur place : on ne revient pas en arrière.
      setCodeError(errorText(error));
    }
  };
  const save = form.handleSubmit(async (values) => {
    try {
      await run(() => api("/auth/password", { body: { password: values.password } }), { quiet: true, success: t("done"), refresh: ["/users/me", "/auth/sessions"] });
      close();
    } catch (error) {
      // Preuve expirée (dix minutes) : il faut un nouveau code, on le dit et on revient à l'envoi.
      if (error instanceof ApiError && error.code === "WRONG_PASSWORD") {
        form.reset();
        setCode("");
        setStep("send");
        setNotice(t("expired"));
        return;
      }
      if (!applyServerErrors(form as never, error)) fail(error);
    }
  });

  return (
    <EditableBlock
      open={step !== "idle"}
      onOpenChange={(open) => setStep(open ? "send" : "idle")}
      summary={account.hasPassword ? t("body") : t("none")}
      action={account.hasPassword ? t("open") : t("create")}
      icon={<KeyRound />}
    >
      <div className="flex flex-col gap-4">
        <Steps current={step === "send" ? 0 : step === "code" ? 1 : 2} labels={[t("steps.identity"), t("steps.code"), t("steps.password")]} />
        {notice ? <Notice tone="warning">{notice}</Notice> : null}

        {step === "send" ? (
          <div className="animate-fade flex flex-col gap-4">
            <p className="text-sm text-ink-2">
              {t("sendBody")} <span className="font-medium text-ink">{account.email}</span>
            </p>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void send();
              }}
            >
              <FormActions onCancel={close} pending={pending} submit={<><Mail />{t("send")}</>} />
            </form>
          </div>
        ) : null}

        {step === "code" ? (
          <form onSubmit={(event) => void verify(event)} noValidate className="animate-fade flex flex-col gap-4">
            <p className="text-[13px] text-gain" aria-live="polite">
              {t("sent", { email: account.email })}
            </p>
            <Field label={t("code")} error={codeError ?? undefined}>
              {(props) => (
                <Input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  className="tabular w-40 tracking-[0.2em]"
                  value={code}
                  onChange={(event) => {
                    setCode(event.target.value.replace(/\D/g, ""));
                    setCodeError(null);
                  }}
                  {...props}
                />
              )}
            </Field>
            <div>
              <ResendCode remaining={remaining} pending={pending} onResend={() => void send()} />
            </div>
            <FormActions onCancel={close} pending={pending} disabled={code.length !== 6} submit={t("verify")} />
          </form>
        ) : null}

        {step === "new" ? (
          <form onSubmit={save} noValidate className="animate-fade flex max-w-md flex-col gap-4">
            <Field label={t("new")} error={fieldError(errors.password?.message)}>
              {(props) => <PasswordInput autoComplete="new-password" {...props} {...form.register("password")} />}
            </Field>
            <Field label={t("confirm")} error={fieldError(errors.confirm?.message)}>
              {(props) => <PasswordInput autoComplete="new-password" {...props} {...form.register("confirm")} />}
            </Field>
            <PasswordRules value={form.watch("password")} />
            <FormActions onCancel={close} pending={pending} submit={t("save")} />
          </form>
        ) : null}
      </div>
    </EditableBlock>
  );
}

/** Repère d'étapes : numéro, libellé, et l'étape en cours annoncée aux lecteurs d'écran. */
function Steps({ current, labels }: { current: number; labels: string[] }) {
  return (
    <ol className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px]">
      {labels.map((label, index) => (
        <li key={label} aria-current={index === current ? "step" : undefined} className={cn("flex items-center gap-2", index === current ? "font-medium text-ink" : index < current ? "text-gain" : "text-muted")}>
          <span className={cn("flex size-5 items-center justify-center rounded-full border text-[11px]", index === current ? "border-accent text-accent" : index < current ? "border-gain" : "border-line")}>
            {index < current ? <Check className="size-3" aria-hidden="true" /> : index + 1}
          </span>
          {label}
        </li>
      ))}
    </ol>
  );
}

/** Codes de secours : montrés une seule fois, à copier ou télécharger avant de fermer. */
function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const t = useTranslations("member.settings.security.mfa");
  const tCommon = useTranslations("common");
  const text = codes.join("\n");
  const download = () => {
    const url = URL.createObjectURL(new Blob([`Taskora\n\n${text}\n`], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "taskora-codes-de-secours.txt";
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="animate-fade flex flex-col gap-4">
      <Notice tone="warning" title={t("codesTitle")}>
        {t("codesBody")}
      </Notice>
      <ul className="tabular grid grid-cols-2 gap-x-6 gap-y-1 border-y border-line py-4 font-mono text-sm text-ink">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          size="sm"
          onClick={() =>
            void navigator.clipboard.writeText(text).then(
              () => toast.success(tCommon("copied")),
              () => undefined,
            )
          }
        >
          <Copy />
          {t("copyCodes")}
        </Button>
        <Button variant="secondary" size="sm" onClick={download}>
          <Download />
          {t("downloadCodes")}
        </Button>
        <Button size="sm" onClick={onDone}>
          {t("doneCodes")}
        </Button>
      </div>
    </div>
  );
}

function MfaSection({ account }: { account: Account }) {
  const t = useTranslations("member.settings.security.mfa");
  const tCommon = useTranslations("common");
  const fieldError = useFieldError();
  const { run, attempt, fail, pending } = useAction();
  const [setup, setSetup] = useState<MfaSetup | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [disabling, setDisabling] = useState(false);
  const [reauth, setReauth] = useState({ password: "", code: "" });
  const form = useZodForm(mfaEnableSchema, { code: "", password: "", emailCode: "" });

  useEffect(() => {
    if (!setup) return;
    let alive = true;
    QRCode.toDataURL(setup.uri, { margin: 1, width: 320, color: { dark: "#0b1533", light: "#ffffff" } }).then(
      (url) => {
        if (alive) setQr(url);
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [setup]);

  const enable = form.handleSubmit(async (values) => {
    try {
      const body = { code: values.code, password: values.password || undefined, emailCode: values.emailCode || undefined };
      const result = await run(() => api<MfaEnabled>("/auth/mfa/enable", { body }), { quiet: true, success: t("enabled") });
      if (result) {
        setCodes(result.recoveryCodes);
        setSetup(null);
        form.reset();
      }
    } catch (error) {
      if (!applyServerErrors(form as never, error)) fail(error);
    }
  });

  if (codes) return <RecoveryCodes
        codes={codes}
        onDone={() => {
          setCodes(null);
          invalidate("/users/me");
        }}
      />;

  if (account.mfaEnabled) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <Badge tone="success">{t("on")}</Badge>
          <span className="text-muted">{t("left", { count: account.recoveryCodesLeft })}</span>
        </p>
        <Button variant="danger-outline" size="sm" onClick={() => setDisabling(true)}>
          <ShieldOff />
          {t("disable")}
        </Button>
        <Dialog open={disabling} onOpenChange={setDisabling}>
          <DialogContent title={t("disableTitle")} description={t("disableBody")} closeLabel={tCommon("close")}>
            <form
              className="flex flex-col gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                void attempt(() => api("/auth/mfa/disable", { body: { password: reauth.password || undefined, code: reauth.code || undefined } }), { success: t("disabled"), refresh: "/users/me" }).then((ok) => {
                  // Un mot de passe ou un code refusé garde la boîte ouverte pour corriger la saisie.
                  if (!ok) return;
                  setReauth({ password: "", code: "" });
                  setDisabling(false);
                });
              }}
            >
              <ReauthFields kind="mfa" value={reauth} onChange={setReauth} />
              <DialogActions>
                <Button type="button" variant="secondary" onClick={() => setDisabling(false)}>
                  {tCommon("cancel")}
                </Button>
                <Button type="submit" variant="danger" pending={pending} disabled={!reauth.password && !reauth.code}>
                  {t("disable")}
                </Button>
              </DialogActions>
            </form>
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  if (setup) {
    return (
      <div className="animate-fade flex flex-col gap-5">
        <p className="text-sm text-ink-2">{t("scan")}</p>
        <div className="flex flex-wrap items-start gap-6">
          {qr ? (
            // QR code calculé dans le navigateur : le secret ne transite par aucun service d'image.
            <img src={qr} alt="" width={160} height={160} className="size-40 border border-line" />
          ) : (
            <div className="size-40 border border-line bg-surface" aria-hidden="true" />
          )}
          <div className="min-w-0">
            <p className="text-[13px] text-muted">{t("key")}</p>
            <p className="mt-1 break-all font-mono text-sm text-ink">{setup.secret}</p>
          </div>
        </div>
        <form onSubmit={enable} noValidate className="flex max-w-md flex-col gap-4">
          {/* La preuve actuelle d'abord : la double authentification la remplacera ensuite. */}
          <ReauthFields
            kind={account.hasPassword ? "password" : "email"}
            value={{ password: form.watch("password") ?? "", code: form.watch("emailCode") ?? "" }}
            onChange={(next) => {
              form.setValue("password", next.password);
              form.setValue("emailCode", next.code);
            }}
            errors={{ password: fieldError(form.formState.errors.password?.message), code: fieldError(form.formState.errors.emailCode?.message) }}
          />
          <div className="flex flex-wrap items-end gap-3">
            <Field label={t("code")} error={fieldError(form.formState.errors.code?.message)}>
              {(props) => <Input inputMode="numeric" autoComplete="one-time-code" maxLength={20} className="tabular w-40" {...props} {...form.register("code")} />}
            </Field>
            <Button type="submit" pending={pending}>
              {t("confirm")}
            </Button>
            <Button type="button" variant="ghost" disabled={pending} onClick={() => setSetup(null)}>
              {tCommon("cancel")}
            </Button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-sm text-ink-2">{t("body")}</p>
      <Button
        size="sm"
        pending={pending}
        onClick={() =>
          void run(() => api<MfaSetup>("/auth/mfa/setup", { method: "POST" })).then((result) => {
            if (result) setSetup(result);
          })
        }
      >
        {t("enable")}
      </Button>
    </div>
  );
}

const VISIBLE = 5;

/** Déplie une longue liste de sessions ou d'appareils ; rien n'est caché, seulement replié. */
function ShowMore({ total, expanded, onToggle }: { total: number; expanded: boolean; onToggle: () => void }) {
  const t = useTranslations("member.settings.security");
  if (total <= VISIBLE) return null;
  return (
    <button type="button" onClick={onToggle} aria-expanded={expanded} className="mt-3 flex items-center gap-1 text-sm font-medium text-accent hover:underline">
      <ChevronDown className={cn("size-4 transition-transform", expanded && "rotate-180")} aria-hidden="true" />
      {expanded ? t("showLess") : t("showMore", { count: total - VISIBLE })}
    </button>
  );
}

function SessionsSection() {
  const t = useTranslations("member.settings.security.sessions");
  const locale = useLocale();
  const sessions = useApi<Sessions>("/auth/sessions");
  const { run, attempt, pending } = useAction();
  const [expanded, setExpanded] = useState(false);
  if (sessions.error && !sessions.data) return <ErrorState error={sessions.error} onRetry={sessions.reload} />;
  if (!sessions.data) return <RowsSkeleton rows={3} />;
  const others = sessions.data.filter((session) => !session.current).length;
  // La session en cours d'abord, puis les plus récentes ; au-delà de cinq, la liste se déplie à la demande.
  const ordered = [...sessions.data].sort((a, b) => Number(b.current) - Number(a.current));
  const shown = expanded ? ordered : ordered.slice(0, VISIBLE);
  return (
    <div>
      <ul className="border-t border-line">
        {shown.map((session) => (
          <li key={session.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line py-3">
            <Monitor className="size-4 shrink-0 text-muted" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 text-sm text-ink">
                {session.device ?? t("unknownDevice")}
                {session.current ? <Badge tone="info">{t("current")}</Badge> : null}
              </p>
              <p className="text-xs text-muted">
                {[session.country ? countryLabel(session.country, locale) : null, t("lastSeen", { date: relative(session.lastSeenAt, locale) })].filter(Boolean).join(" · ")}
              </p>
            </div>
            {!session.current ? (
              <Button variant="ghost" size="sm" onClick={() => void attempt(() => api(`/auth/sessions/${session.id}`, { method: "DELETE" }), { success: t("revoked"), refresh: "/auth/sessions" })}>
                <LogOut />
                {t("revoke")}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      <ShowMore total={ordered.length} expanded={expanded} onToggle={() => setExpanded((value) => !value)} />
      {others ? (
        <Button variant="secondary" size="sm" className="mt-4" pending={pending} onClick={() => void run(() => api("/auth/sessions/revoke-others", { method: "POST" }), { success: t("othersRevoked"), refresh: "/auth/sessions" })}>
          {t("revokeOthers")}
        </Button>
      ) : null}
    </div>
  );
}

function DevicesSection() {
  const t = useTranslations("member.settings.security.devices");
  const locale = useLocale();
  const devices = useApi<Devices>("/auth/devices");
  const { attempt } = useAction();
  const [expanded, setExpanded] = useState(false);
  if (devices.error && !devices.data) return <ErrorState error={devices.error} onRetry={devices.reload} />;
  if (!devices.data) return <RowsSkeleton rows={3} />;
  // Les appareils bloqués d'abord : ce sont ceux sur lesquels on revient.
  const ordered = [...devices.data].sort((a, b) => Number(Boolean(b.blockedAt)) - Number(Boolean(a.blockedAt)));
  const shown = expanded ? ordered : ordered.slice(0, VISIBLE);
  return (
    <div>
    <ul className="border-t border-line">
      {shown.map((device) => (
        <li key={device.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line py-3">
          <Monitor className={cn("size-4 shrink-0", device.blockedAt ? "text-danger" : "text-muted")} aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-2 text-sm text-ink">
              {device.label}
              {device.blockedAt ? <Badge tone="danger">{t("blocked")}</Badge> : null}
            </p>
            <p className="text-xs text-muted">{[device.lastCountry ? countryLabel(device.lastCountry, locale) : null, t("firstSeen", { date: date(device.firstSeenAt, locale, "day") })].filter(Boolean).join(" · ")}</p>
          </div>
          {device.blockedAt ? (
            <Button variant="ghost" size="sm" onClick={() => void attempt(() => api(`/auth/devices/${device.id}/unblock`, { method: "POST" }), { success: t("done"), refresh: "/auth" })}>
              {t("unblock")}
            </Button>
          ) : (
            <ConfirmAction
              trigger={
                <Button variant="ghost" size="sm">
                  <Ban />
                  {t("block")}
                </Button>
              }
              title={t("blockTitle")}
              description={t("body")}
              confirmLabel={t("block")}
              danger
              onConfirm={() => attempt(() => api(`/auth/devices/${device.id}/block`, { method: "POST" }), { success: t("done"), refresh: "/auth" })}
            />
          )}
        </li>
      ))}
    </ul>
    <ShowMore total={ordered.length} expanded={expanded} onToggle={() => setExpanded((value) => !value)} />
    </div>
  );
}

function LogSection() {
  const t = useTranslations("member.settings.security.log");
  const locale = useLocale();
  const { get, set } = useSearch();
  const page = Math.max(1, Number(get("logPage", "1")) || 1);
  const log = useApi<SecurityLog>(`/auth/security-log?page=${page}&perPage=15`, { keep: true });
  if (log.error && !log.data) return <ErrorState error={log.error} onRetry={log.reload} />;
  if (!log.data) return <RowsSkeleton rows={4} />;
  if (!log.data.items.length) return <p className="text-sm text-muted">{t("empty")}</p>;
  return (
    <div className={cn("transition-opacity", log.stale && "opacity-50")}>
      <ul className="border-t border-line">
        {log.data.items.map((item) => (
          <li key={item.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 border-b border-line py-2.5 text-sm">
            <span className={cn("min-w-0 flex-1", item.severity === "WARNING" || item.severity === "CRITICAL" ? "text-danger" : "text-ink")}>
              {t.has(`types.${item.type}` as Parameters<typeof t>[0]) ? t(`types.${item.type}` as Parameters<typeof t>[0]) : item.type}
            </span>
            <span className="text-xs text-muted">{[item.country ? countryLabel(item.country, locale) : null, item.ip].filter(Boolean).join(" · ")}</span>
            <span className="tabular text-xs text-muted">{date(item.createdAt, locale)}</span>
          </li>
        ))}
      </ul>
      <Pagination page={log.data.page} perPage={log.data.perPage} total={log.data.total} onPage={(next) => set({ logPage: next }, { keepPage: true })} />
    </div>
  );
}

export default function SecurityPage() {
  const t = useTranslations("member.settings.security");
  const account = useAccount();
  const data = account.data;
  if (account.error && !data) return <ErrorState error={account.error} onRetry={account.reload} />;
  if (!data) return <RowsSkeleton rows={6} />;
  return (
    <div>
      <SettingsSection title={t("password.title")} index={0}>
        <PasswordSection account={data} />
      </SettingsSection>
      <SettingsSection title={t("mfa.title")} index={1}>
        <MfaSection account={data} />
      </SettingsSection>
      <SettingsSection title={t("sessions.title")} index={2}>
        <SessionsSection />
      </SettingsSection>
      <SettingsSection title={t("devices.title")} description={t("devices.body")} index={3}>
        <DevicesSection />
      </SettingsSection>
      <SettingsSection title={t("log.title")} index={4} className="border-b-0">
        <LogSection />
      </SettingsSection>
    </div>
  );
}
