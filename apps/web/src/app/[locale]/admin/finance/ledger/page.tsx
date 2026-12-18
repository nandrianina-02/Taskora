import { adminMeta } from "@/components/admin/meta";
import { LedgerScreen } from "@/components/admin/screens/finance";

export const generateMetadata = adminMeta("ledger");

export default function Page() {
  return <LedgerScreen />;
}
