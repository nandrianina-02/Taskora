import { adminMeta } from "@/components/admin/meta";
import { TicketScreen } from "@/components/admin/screens/support";

export const generateMetadata = adminMeta("ticket");

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TicketScreen id={id} />;
}
