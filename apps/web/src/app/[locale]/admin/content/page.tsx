import { adminMeta } from "@/components/admin/meta";
import { PagesScreen } from "@/components/admin/screens/content";

export const generateMetadata = adminMeta("pages");

export default function Page() {
  return <PagesScreen />;
}
