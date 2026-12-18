import { adminMeta } from "@/components/admin/meta";
import { RulesScreen } from "@/components/admin/screens/finance";

export const generateMetadata = adminMeta("rules");

export default function Page() {
  return <RulesScreen />;
}
