import { adminMeta } from "@/components/admin/meta";
import { WebhookScreen } from "@/components/admin/screens/conversions";

export const generateMetadata = adminMeta("webhook");

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <WebhookScreen id={id} />;
}
