import { adminMeta } from "@/components/admin/meta";
import { OverviewScreen } from "@/components/admin/screens/overview";

export const generateMetadata = adminMeta("overview");

export default function Page() {
  return <OverviewScreen />;
}
