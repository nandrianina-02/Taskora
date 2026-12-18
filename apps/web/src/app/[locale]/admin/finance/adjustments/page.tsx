import { adminMeta } from "@/components/admin/meta";
import { AdjustmentsScreen } from "@/components/admin/screens/finance";

export const generateMetadata = adminMeta("adjustments");

export default function Page() {
  return <AdjustmentsScreen />;
}
