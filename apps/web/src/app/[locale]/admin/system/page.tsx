import { adminMeta } from "@/components/admin/meta";
import { AuditScreen } from "@/components/admin/screens/system";

export const generateMetadata = adminMeta("audit");

export default function Page() {
  return <AuditScreen />;
}
