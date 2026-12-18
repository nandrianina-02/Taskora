import { adminMeta } from "@/components/admin/meta";
import { DisputesScreen } from "@/components/admin/screens/support";

export const generateMetadata = adminMeta("disputes");

export default function Page() {
  return <DisputesScreen />;
}
