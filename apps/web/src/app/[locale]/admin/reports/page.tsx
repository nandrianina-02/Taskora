import { adminMeta } from "@/components/admin/meta";
import { ReportsScreen } from "@/components/admin/screens/reports";

export const generateMetadata = adminMeta("reports");

export default function Page() {
  return <ReportsScreen />;
}
