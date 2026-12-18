import { adminMeta } from "@/components/admin/meta";
import { RatesScreen } from "@/components/admin/screens/finance";

export const generateMetadata = adminMeta("rates");

export default function Page() {
  return <RatesScreen />;
}
