import { adminMeta } from "@/components/admin/meta";
import { WithdrawalsScreen } from "@/components/admin/screens/withdrawals";

export const generateMetadata = adminMeta("withdrawals");

export default function Page() {
  return <WithdrawalsScreen />;
}
