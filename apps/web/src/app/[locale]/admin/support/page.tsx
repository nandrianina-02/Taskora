import { adminMeta } from "@/components/admin/meta";
import { TicketsScreen } from "@/components/admin/screens/support";

export const generateMetadata = adminMeta("support");

export default function Page() {
  return <TicketsScreen />;
}
