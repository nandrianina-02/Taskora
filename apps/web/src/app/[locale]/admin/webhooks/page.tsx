import { adminMeta } from "@/components/admin/meta";
import { WebhooksScreen } from "@/components/admin/screens/conversions";

export const generateMetadata = adminMeta("webhooks");

export default function Page() {
  return <WebhooksScreen />;
}
