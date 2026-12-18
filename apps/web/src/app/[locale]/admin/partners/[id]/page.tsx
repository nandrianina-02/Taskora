import { adminMeta } from "@/components/admin/meta";
import { PartnerScreen } from "@/components/admin/screens/partners";

export const generateMetadata = adminMeta("partner");

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PartnerScreen id={id} />;
}
