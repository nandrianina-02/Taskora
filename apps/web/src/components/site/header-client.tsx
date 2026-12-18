"use client";

import { Button, Dialog, DialogContent, DialogTrigger } from "@taskora/ui";
import { ArrowRight, Menu as MenuIcon } from "lucide-react";
import NextLink from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Link } from "@/i18n/navigation";
import type { PublicPath } from "@/i18n/routing";
import type { SessionState } from "@/lib/api-types";
import { useApi } from "@/lib/hooks";
import { LocaleSwitch, ThemeSwitch } from "../switches";

/** Boutons du compte : l'état de session est lu dans le navigateur, la page publique reste statique. */
export function AccountButtons({ login, signup, space }: { login: string; signup: string; space: string }) {
  const locale = useLocale();
  const { data } = useApi<SessionState>("/auth/session");
  if (data?.authenticated) {
    return (
      <Button asChild size="sm" className="ml-2">
        <NextLink href={`/${locale}/app`}>
          {space}
          <ArrowRight />
        </NextLink>
      </Button>
    );
  }
  return (
    <div className="ml-2 hidden items-center gap-2 sm:flex">
      <Button asChild variant="ghost" size="sm">
        <Link href="/login">{login}</Link>
      </Button>
      <Button asChild size="sm">
        <Link href="/signup">{signup}</Link>
      </Button>
    </div>
  );
}

export function MobileNav({ items }: { items: { href: PublicPath; label: string }[] }) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="inline-flex size-9 items-center justify-center rounded-md text-ink-2 hover:bg-surface lg:hidden" aria-label={t("common.openMenu")}>
        <MenuIcon className="size-5" />
      </DialogTrigger>
      <DialogContent title={t("common.menu")} closeLabel={t("common.close")} className="top-0 h-full max-h-none max-w-none translate-x-0 left-0 w-full border-0 sm:left-auto sm:right-0 sm:max-w-sm sm:border-l">
        <nav className="-mx-1 flex flex-col">
          {items.map((item) => (
            <Link key={item.href} href={item.href} onClick={() => setOpen(false)} className="border-b border-line px-1 py-3.5 text-[15px] text-ink">
              {item.label}
            </Link>
          ))}
          <Link href="/help" onClick={() => setOpen(false)} className="border-b border-line px-1 py-3.5 text-[15px] text-ink">
            {t("site.nav.help")}
          </Link>
        </nav>
        <div className="mt-6 flex flex-col gap-2">
          <Button asChild size="lg">
            <Link href="/signup">{t("site.nav.signup")}</Link>
          </Button>
          <Button asChild variant="secondary" size="lg">
            <Link href="/login">{t("site.nav.login")}</Link>
          </Button>
        </div>
        <div className="mt-6 flex items-center gap-2 border-t border-line pt-4">
          <LocaleSwitch />
          <ThemeSwitch />
        </div>
      </DialogContent>
    </Dialog>
  );
}
