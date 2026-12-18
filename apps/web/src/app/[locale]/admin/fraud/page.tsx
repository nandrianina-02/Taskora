import { adminMeta } from "@/components/admin/meta";
import { FraudScreen } from "@/components/admin/screens/fraud";

export const generateMetadata = adminMeta("fraud");

export default function Page() {
  return <FraudScreen />;
}
