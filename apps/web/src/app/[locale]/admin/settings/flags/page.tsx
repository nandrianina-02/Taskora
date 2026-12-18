import { adminMeta } from "@/components/admin/meta";
import { FlagsScreen } from "@/components/admin/screens/settings";

export const generateMetadata = adminMeta("flags");

export default function Page() {
  return <FlagsScreen />;
}
