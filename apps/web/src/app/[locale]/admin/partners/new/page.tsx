import { adminMeta } from "@/components/admin/meta";
import { PartnerNewScreen } from "@/components/admin/screens/partners";

export const generateMetadata = adminMeta("partnerNew");

export default function Page() {
  return <PartnerNewScreen />;
}
