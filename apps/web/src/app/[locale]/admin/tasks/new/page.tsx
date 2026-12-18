import { adminMeta } from "@/components/admin/meta";
import { TaskNewScreen } from "@/components/admin/screens/offers";

export const generateMetadata = adminMeta("taskNew");

export default function Page() {
  return <TaskNewScreen />;
}
