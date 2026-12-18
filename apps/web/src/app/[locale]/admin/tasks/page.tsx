import { adminMeta } from "@/components/admin/meta";
import { TasksScreen } from "@/components/admin/screens/offers";

export const generateMetadata = adminMeta("tasks");

export default function Page() {
  return <TasksScreen />;
}
