"use client";

import { Button, Field, Input, Notice, Select, Textarea } from "@taskora/ui";
import { CONTACT_TOPICS } from "@taskora/shared";
import { contactSchema } from "@taskora/validation";
import { CircleCheck, LifeBuoy } from "lucide-react";
import NextLink from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Captcha } from "@/components/captcha";
import { api } from "@/lib/api";
import { applyServerErrors, useFieldError, useZodForm } from "@/lib/forms";
import { useAction } from "@/lib/hooks";

export function ContactForm({ siteKey }: { siteKey: string | null }) {
  const t = useTranslations("site.contactPage");
  const locale = useLocale();
  const fieldError = useFieldError();
  const { run, pending } = useAction();
  const [sent, setSent] = useState(false);
  const [captcha, setCaptcha] = useState<string | undefined>();
  const form = useZodForm(contactSchema, { name: "", email: "", topic: "GENERAL", message: "", website: "" });
  const { errors } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    try {
      await run(() => api("/public/contact", { body: { ...values, captchaToken: captcha } }), { quiet: true });
      setSent(true);
    } catch (error) {
      if (!applyServerErrors(form as never, error)) await run(() => Promise.reject(error));
    }
  });

  if (sent) {
    return (
      <div className="max-w-xl">
        <Notice tone="success" icon={<CircleCheck />} title={t("sentTitle")}>
          {t("sent")}
        </Notice>
      </div>
    );
  }

  return (
    <div className="grid gap-12 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <form onSubmit={submit} noValidate className="flex max-w-xl flex-col gap-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label={t("name")} error={fieldError(errors.name?.message)}>
            {(props) => <Input autoComplete="name" {...props} {...form.register("name")} />}
          </Field>
          <Field label={t("email")} error={fieldError(errors.email?.message)}>
            {(props) => <Input type="email" autoComplete="email" {...props} {...form.register("email")} />}
          </Field>
        </div>
        <Field label={t("topic")} error={fieldError(errors.topic?.message)}>
          {(props) => (
            <Select {...props} {...form.register("topic")}>
              {CONTACT_TOPICS.map((topic) => (
                <option key={topic} value={topic}>
                  {t(`topics.${topic}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t("message")} hint={t("messageHint")} error={fieldError(errors.message?.message)}>
          {(props) => <Textarea rows={7} {...props} {...form.register("message")} />}
        </Field>
        {/* Champ piège : invisible pour une personne, rempli par les robots. */}
        <input type="text" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" {...form.register("website")} />
        <Captcha siteKey={siteKey} locale={locale} onToken={setCaptcha} />
        <div>
          <Button type="submit" pending={pending}>
            {t("send")}
          </Button>
        </div>
      </form>
      <aside className="border-t border-line pt-6 lg:border-l lg:border-t-0 lg:pl-10 lg:pt-0">
        <LifeBuoy className="size-5 text-muted" aria-hidden="true" />
        <p className="mt-3 text-[15px] leading-relaxed text-ink-2">{t("lead")}</p>
        <Button asChild variant="secondary" className="mt-5">
          <NextLink href={`/${locale}/app/support`}>{t("member")}</NextLink>
        </Button>
      </aside>
    </div>
  );
}
