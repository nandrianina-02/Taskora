import { Button, Logo } from "@taskora/ui";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

export default function NotFound() {
  const t = useTranslations("states");
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center px-6">
      <Logo className="text-ink" />
      <p className="animate-rise mt-12 text-sm text-muted">404</p>
      <h1 className="animate-rise stagger-1 mt-2 text-3xl font-bold text-ink">{t("notFoundTitle")}</h1>
      <p className="animate-rise stagger-2 mt-3 text-[15px] text-ink-2">{t("notFoundBody")}</p>
      <div className="animate-rise stagger-3 mt-8">
        <Button asChild variant="secondary">
          <Link href="/">{t("home")}</Link>
        </Button>
      </div>
    </main>
  );
}
