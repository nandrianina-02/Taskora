import { adminMeta } from "@/components/admin/meta";
import { ConversionsScreen } from "@/components/admin/screens/conversions";

export const generateMetadata = adminMeta("conversions");

export default function Page() {
  return <ConversionsScreen />;
}
