"use client";

import { Button, Field, Input, Notice } from "@taskora/ui";
import { CircleCheck, MailWarning } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { useAction } from "@/lib/hooks";
import { AUTH_FIELD, goTo } from "./parts";

type Outcome = "idle" | "done" | "login" | "failed";

/**
 * Lien à usage unique reçu par e-mail. Le jeton n'est consommé qu'au clic :
 * les antivirus de messagerie qui ouvrent les liens à l'avance ne doivent pas
 * le griller à la place du destinataire.
 */
export function TokenAction({ kind, token }: { kind: "verify" | "email"; token: string }) {
  const t = useTranslations("auth");
  const locale = useLocale();
  const { run, pending } = useAction();
  const [outcome, setOutcome] = useState<Outcome>(token ? "idle" : "failed");
  const copy = kind === "verify" ? "verify" : "confirmEmail";

  const confirm = async () => {
    try {
      if (kind === "verify") {
        const result = await run(() => api<{ status: string }>("/auth/verify-email", { body: { token } }), { quiet: true });
        if (result?.status === "signed_in") return goTo(`/${locale}/app`);
        setOutcome("login");
      } else {
        await run(() => api("/users/confirm-email", { body: { token } }), { quiet: true });
        setOutcome("done");
      }
    } catch {
      setOutcome("failed");
    }
  };

  if (outcome === "idle") {
    return (
      <div className="animate-rise stagger-1 flex flex-col gap-4">
        <Button size="lg" pending={pending} onClick={() => void confirm()}>
          {t(kind === "verify" ? "verify.confirm" : "confirmEmail.confirm")}
        </Button>
      </div>
    );
  }
  if (outcome === "done" || outcome === "login") {
    return (
      <Notice tone="success" icon={<CircleCheck />} title={t(`${copy}.doneTitle`)}>
        <p>{t(`${copy}.doneBody`)}</p>
        {kind === "verify" ? (
          <Link href="/login" className="mt-2 inline-block font-medium text-accent hover:underline">
            {t("verify.login")}
          </Link>
        ) : (
          <a href={`/${locale}/app/settings`} className="mt-2 inline-block font-medium text-accent hover:underline">
            {t("confirmEmail.space")}
          </a>
        )}
      </Notice>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <Notice tone="warning" icon={<MailWarning />} title={t(`${copy}.failedTitle`)}>
        {t(`${copy}.failedBody`)}
      </Notice>
      {kind === "verify" ? <Resend /> : null}
    </div>
  );
}

function Resend() {
  const t = useTranslations("auth");
  const { run, pending } = useAction();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  if (sent) return <p className="text-sm text-ink-2">{t("login.resent")}</p>;
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        // Confirmation seulement si l'envoi a abouti ; une erreur s'affiche en notification.
        void run(() => api("/auth/resend-verification", { body: { email } }).then(() => true)).then((done) => {
          if (done) setSent(true);
        });
      }}
    >
      <Field label={t("login.email")}>{(props) => <Input type="email" required autoComplete="email" className={AUTH_FIELD} value={email} onChange={(event) => setEmail(event.target.value)} {...props} />}</Field>
      <Button type="submit" variant="secondary" pending={pending}>
        {t("login.resend")}
      </Button>
    </form>
  );
}
