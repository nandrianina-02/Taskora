"use client";

import { Button, Field, Input, Notice } from "@taskora/ui";
import { loginSchema, mfaChallengeSchema } from "@taskora/validation";
import { CircleAlert, CircleCheck, Clock, KeyRound, MailWarning, ServerCrash, ShieldCheck, WifiOff } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { Captcha } from "@/components/captcha";
import { AUTH_FIELD, GoogleButton, goTo, PasswordInput, safeNext } from "@/components/auth/parts";
import { Link } from "@/i18n/navigation";
import { api, toApiError } from "@/lib/api";
import { useFieldError, useZodForm } from "@/lib/forms";
import { useAction, useErrorText } from "@/lib/hooks";

type LoginResult = { status: "signed_in" } | { status: "mfa_required"; challenge: string };

type Failure = { tone: "danger" | "warning"; icon: ReactNode; title?: string; text: string };

/**
 * Un titre court par cause, le détail en dessous : on comprend d'un regard si
 * l'on s'est trompé de mot de passe ou si le service est en cause, et donc
 * s'il sert à quelque chose de réessayer.
 */
function useFailure() {
  const t = useTranslations("auth.login.failure");
  const errorText = useErrorText();
  return (error: unknown): Failure => {
    const failed = toApiError(error);
    const text = errorText(failed);
    if (failed.code === "INVALID_CREDENTIALS") return { tone: "danger", icon: <KeyRound />, title: t("credentials"), text };
    if (failed.code === "LOGIN_LOCKED" || failed.status === 429) return { tone: "warning", icon: <Clock />, title: t("locked"), text };
    if (failed.status === 0) return { tone: "danger", icon: <WifiOff />, title: t("network"), text };
    if (failed.status >= 500) return { tone: "danger", icon: <ServerCrash />, title: t("server"), text };
    return { tone: "danger", icon: <CircleAlert />, text };
  };
}

function FailureNotice({ failure }: { failure: Failure }) {
  return (
    <Notice tone={failure.tone} icon={failure.icon} title={failure.title}>
      {failure.text}
    </Notice>
  );
}

/** Affichée seulement une fois la session ouverte, pendant le chargement de l'espace. */
function SignedIn({ text }: { text: string }) {
  return (
    <Notice tone="success" icon={<CircleCheck />}>
      {text}
    </Notice>
  );
}

export function LoginForm({ next, email, googleEnabled, siteKey }: { next: string | null; email: string; googleEnabled: boolean; siteKey: string | null }) {
  const t = useTranslations("auth");
  const locale = useLocale();
  const fieldError = useFieldError();
  const describe = useFailure();
  const { run, pending } = useAction();
  const [challenge, setChallenge] = useState<string | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [unverified, setUnverified] = useState(false);
  const [resent, setResent] = useState(false);
  const [captcha, setCaptcha] = useState<string | undefined>();
  const form = useZodForm(loginSchema, { email, password: "" });
  const { errors } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    setFailure(null);
    setUnverified(false);
    try {
      const result = await run(() => api<LoginResult>("/auth/login", { body: { ...values, captchaToken: captcha } }), { quiet: true });
      if (result?.status === "mfa_required") setChallenge(result.challenge);
      else {
        setSignedIn(true);
        goTo(safeNext(next, locale));
      }
    } catch (error) {
      if (toApiError(error).code === "EMAIL_UNVERIFIED") setUnverified(true);
      setFailure(describe(error));
    }
  });

  // « Lien renvoyé » seulement si la requête a abouti ; sinon l'erreur s'affiche
  // en notification et le bouton reste disponible pour réessayer.
  const resend = async () => {
    const done = await run(() => api("/auth/resend-verification", { body: { email: form.getValues("email") } }).then(() => true));
    if (done) setResent(true);
  };

  if (challenge) return <MfaStep challenge={challenge} next={next} onBack={() => setChallenge(null)} />;

  return (
    <div className="animate-rise stagger-1">
      {googleEnabled ? <GoogleButton locale={locale} /> : null}
      <form onSubmit={submit} noValidate className="flex flex-col gap-5">
        {signedIn ? <SignedIn text={t("login.success")} /> : null}
        {failure && !unverified ? <FailureNotice failure={failure} /> : null}
        {unverified ? (
          <Notice tone="warning" icon={<MailWarning />} title={resent ? t("login.resent") : t("login.unverified")}>
            {resent ? null : (
              <Button type="button" variant="link" onClick={() => void resend()}>
                {t("login.resend")}
              </Button>
            )}
          </Notice>
        ) : null}
        <Field label={t("login.email")} error={fieldError(errors.email?.message)}>
          {(props) => <Input type="email" autoComplete="email" autoFocus={!email} className={AUTH_FIELD} {...props} {...form.register("email")} />}
        </Field>
        <Field label={t("login.password")} error={fieldError(errors.password?.message)}>
          {(props) => <PasswordInput autoComplete="current-password" autoFocus={Boolean(email)} className={AUTH_FIELD} {...props} {...form.register("password")} />}
        </Field>
        <div className="-mt-2 text-right">
          <Link href="/forgot-password" className="rounded-sm text-sm font-medium text-accent hover:underline">
            {t("login.forgot")}
          </Link>
        </div>
        <Captcha siteKey={siteKey} locale={locale} onToken={setCaptcha} />
        {/* La roue reste pendant le chargement de l'espace : un second clic
            relancerait une connexion déjà réussie. */}
        <Button type="submit" size="lg" pending={pending || signedIn}>
          {t("login.submit")}
        </Button>
      </form>
      <p className="mt-8 text-sm text-muted">
        {t("login.noAccount")}{" "}
        <Link href="/signup" className="font-medium text-accent hover:underline">
          {t("login.signup")}
        </Link>
      </p>
    </div>
  );
}

export function MfaStep({ challenge, next, onBack }: { challenge: string; next: string | null; onBack: () => void }) {
  const t = useTranslations("auth.mfa");
  const locale = useLocale();
  const tl = useTranslations("auth.login");
  const fieldError = useFieldError();
  const describe = useFailure();
  const { run, pending } = useAction();
  const [failure, setFailure] = useState<Failure | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const form = useZodForm(mfaChallengeSchema, { challenge, code: "" });
  const submit = form.handleSubmit(async (values) => {
    setFailure(null);
    try {
      await run(() => api("/auth/mfa", { body: values }), { quiet: true });
      setSignedIn(true);
      goTo(safeNext(next, locale));
    } catch (error) {
      setFailure(describe(error));
      form.setValue("code", "");
    }
  });
  return (
    <form onSubmit={submit} noValidate className="animate-rise flex flex-col gap-5">
      <div className="flex items-start gap-3">
        <ShieldCheck className="mt-1 size-5 shrink-0 text-accent" aria-hidden="true" />
        <div>
          <h2 className="font-sans text-lg font-semibold tracking-normal text-ink">{t("title")}</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted">{t("body")}</p>
        </div>
      </div>
      {signedIn ? <SignedIn text={tl("successMfa")} /> : null}
      {failure ? <FailureNotice failure={failure} /> : null}
      <Field label={t("code")} error={fieldError(form.formState.errors.code?.message)}>
        {(props) => <Input inputMode="text" autoComplete="one-time-code" autoFocus className={`tabular tracking-[0.2em] ${AUTH_FIELD}`} maxLength={20} {...props} {...form.register("code")} />}
      </Field>
      <Button type="submit" size="lg" pending={pending || signedIn}>
        {t("submit")}
      </Button>
      <Button type="button" variant="ghost" onClick={onBack}>
        {t("back")}
      </Button>
    </form>
  );
}
