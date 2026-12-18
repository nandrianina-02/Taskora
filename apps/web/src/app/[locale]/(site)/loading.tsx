import { Loader } from "@taskora/ui";
import { useTranslations } from "next-intl";

export default function Loading() {
  const t = useTranslations("common");
  return (
    <div className="mx-auto max-w-6xl px-5 py-24 lg:px-8">
      <Loader label={t("loading")} />
    </div>
  );
}
