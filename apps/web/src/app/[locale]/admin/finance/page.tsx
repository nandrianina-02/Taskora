import { adminMeta } from "@/components/admin/meta";
import { TreasuryScreen } from "@/components/admin/screens/finance";

export const generateMetadata = adminMeta("treasury");

export default function Page() {
  return <TreasuryScreen />;
}
