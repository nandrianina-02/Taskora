import { adminMeta } from "@/components/admin/meta";
import { SettlementsScreen } from "@/components/admin/screens/finance";

export const generateMetadata = adminMeta("settlements");

export default function Page() {
  return <SettlementsScreen />;
}
