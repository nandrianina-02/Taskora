import { Logo } from "@taskora/ui";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { PublicPath } from "@/i18n/routing";
import type { PublicSettings } from "@/lib/api-types";
import { publicApi } from "@/lib/server-api";
import { settingText } from "@/lib/format";

export async function SiteFooter({ locale }: { locale: string }) {
  const t = await getTranslations("site");
  const settings = await publicApi<PublicSettings>("/settings", locale);
  const legalName = settingText(settings?.values["platform.legalName"]);
  const columns: { title: string; links: { href: PublicPath; label: string }[] }[] = [
    {
      title: t("footer.platform"),
      links: [
        { href: "/missions", label: t("nav.missions") },
        { href: "/how-it-works", label: t("nav.how") },
        { href: "/payouts", label: t("nav.payouts") },
        { href: "/referral", label: t("nav.referral") },
        { href: "/about", label: t("footer.about") },
      ],
    },
    {
      title: t("footer.support"),
      links: [
        { href: "/faq", label: t("nav.faq") },
        { href: "/help", label: t("nav.help") },
        { href: "/contact", label: t("footer.contact") },
        { href: "/status", label: t("footer.status") },
      ],
    },
    {
      title: t("footer.legal"),
      links: [
        { href: "/terms", label: t("footer.terms") },
        { href: "/privacy", label: t("footer.privacy") },
        { href: "/cookies", label: t("footer.cookies") },
        { href: "/rewards-policy", label: t("footer.rewardsPolicy") },
        { href: "/withdrawal-policy", label: t("footer.withdrawalPolicy") },
        { href: "/antifraud", label: t("footer.antifraud") },
      ],
    },
  ];
  return (
    <footer className="border-t border-line bg-surface">
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-14 lg:grid-cols-[1.4fr_repeat(3,1fr)] lg:px-8">
        <div className="flex max-w-xs flex-col gap-4">
          <Logo className="text-ink" />
          <p className="text-sm leading-relaxed text-muted">{t("footer.tagline")}</p>
        </div>
        {columns.map((column) => (
          <div key={column.title}>
            <h2 className="font-sans text-[13px] font-semibold tracking-normal text-ink">{column.title}</h2>
            <ul className="mt-4 flex flex-col gap-2.5">
              {column.links.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className="text-sm text-muted hover:text-ink">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-5 py-6 text-[13px] text-muted sm:flex-row sm:justify-between lg:px-8">
          <span>{t("footer.rights", { year: new Date().getFullYear() })}</span>
          <span>{legalName ? t("footer.operator", { name: legalName }) : t("footer.operatorPending")}</span>
        </div>
      </div>
    </footer>
  );
}
