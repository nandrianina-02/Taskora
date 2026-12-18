import { adminMeta } from "@/components/admin/meta";
import { IncidentsScreen } from "@/components/admin/screens/content";

export const generateMetadata = adminMeta("incidents");

export default function Page() {
  return <IncidentsScreen />;
}
