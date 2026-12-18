import { adminMeta } from "@/components/admin/meta";
import { SubmissionsScreen } from "@/components/admin/screens/offers";

export const generateMetadata = adminMeta("submissions");

export default function Page() {
  return <SubmissionsScreen />;
}
