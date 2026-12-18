import { adminMeta } from "@/components/admin/meta";
import { BlocksScreen } from "@/components/admin/screens/fraud";

export const generateMetadata = adminMeta("blocks");

export default function Page() {
  return <BlocksScreen />;
}
