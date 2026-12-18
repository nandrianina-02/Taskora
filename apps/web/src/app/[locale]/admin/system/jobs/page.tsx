import { adminMeta } from "@/components/admin/meta";
import { JobsScreen } from "@/components/admin/screens/system";

export const generateMetadata = adminMeta("jobs");

export default function Page() {
  return <JobsScreen />;
}
