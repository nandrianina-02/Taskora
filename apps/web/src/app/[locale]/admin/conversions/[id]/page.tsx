import { adminMeta } from "@/components/admin/meta";
import { ConversionScreen } from "@/components/admin/screens/conversions";

export const generateMetadata = adminMeta("conversion");

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ConversionScreen id={id} />;
}
