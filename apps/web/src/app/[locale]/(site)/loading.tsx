import { Loader } from "@taskora/ui";
import { useTranslations } from "next-intl";

export default function Loading() {
  const t = useTranslations("common");
  return (
    <div className="site-container py-24">
      <Loader label={t("loading")} />
    </div>
  );
}
