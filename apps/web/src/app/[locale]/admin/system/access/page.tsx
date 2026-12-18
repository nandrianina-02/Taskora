import { adminMeta } from "@/components/admin/meta";
import { AccessScreen } from "@/components/admin/screens/system";

export const generateMetadata = adminMeta("access");

export default function Page() {
  return <AccessScreen />;
}
