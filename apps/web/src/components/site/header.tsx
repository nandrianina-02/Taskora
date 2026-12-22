import { Logo } from "@taskora/ui";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { LocaleSwitch, ThemeSwitch } from "../switches";
import { AccountButtons, MobileNav } from "./header-client";

const NAV = [
  { href: "/missions", key: "missions" },
  { href: "/how-it-works", key: "how" },
  { href: "/payouts", key: "payouts" },
  { href: "/referral", key: "referral" },
  { href: "/faq", key: "faq" },
] as const;

export async function SiteHeader() {
  const t = await getTranslations("site.nav");
  const items = NAV.map((item) => ({ href: item.href, label: t(item.key) }));
  return (
    <header className="sticky top-0 z-40 select-none border-b border-line bg-canvas">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-8 px-5 lg:px-8">
        <Link href="/" className="text-ink" aria-label="Taskora">
          <Logo />
        </Link>
        <nav aria-label={t("main")} className="hidden items-center gap-1 lg:flex">
          {items.map((item) => (
            <Link key={item.href} href={item.href} className="rounded-md px-3 py-2 text-[14px] text-ink-2 hover:text-ink">
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1">
          <div className="hidden items-center gap-1 sm:flex">
            <LocaleSwitch />
            <ThemeSwitch />
          </div>
          <AccountButtons login={t("login")} signup={t("signup")} space={t("space")} />
          <MobileNav items={items} />
        </div>
      </div>
    </header>
  );
}
