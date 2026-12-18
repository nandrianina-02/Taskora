import { Loader } from "@taskora/ui";
import { useTranslations } from "next-intl";

export default function Loading() {
  const t = useTranslations("common");
  return (
    <div className="py-20">
      <Loader label={t("loading")} />
    </div>
  );
}
