import { adminMeta } from "@/components/admin/meta";
import { OffersScreen } from "@/components/admin/screens/offers";

export const generateMetadata = adminMeta("offers");

export default function Page() {
  return <OffersScreen />;
}
