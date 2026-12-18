import { adminMeta } from "@/components/admin/meta";
import { AnalyticsScreen } from "@/components/admin/screens/overview";

export const generateMetadata = adminMeta("analytics");

export default function Page() {
  return <AnalyticsScreen />;
}
