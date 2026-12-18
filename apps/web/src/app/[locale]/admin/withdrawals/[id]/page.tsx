import { adminMeta } from "@/components/admin/meta";
import { WithdrawalScreen } from "@/components/admin/screens/withdrawals";

export const generateMetadata = adminMeta("withdrawal");

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <WithdrawalScreen id={id} />;
}
