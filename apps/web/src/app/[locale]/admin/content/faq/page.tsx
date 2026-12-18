import { adminMeta } from "@/components/admin/meta";
import { FaqScreen } from "@/components/admin/screens/content";

export const generateMetadata = adminMeta("faq");

export default function Page() {
  return <FaqScreen />;
}
