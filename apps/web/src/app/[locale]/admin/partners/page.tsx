import { adminMeta } from "@/components/admin/meta";
import { PartnersScreen } from "@/components/admin/screens/partners";

export const generateMetadata = adminMeta("partners");

export default function Page() {
  return <PartnersScreen />;
}
