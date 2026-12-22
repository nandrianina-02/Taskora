import { adminMeta } from "@/components/admin/meta";
import { AssistantScreen } from "@/components/admin/screens/assistant";

export const generateMetadata = adminMeta("assistant");

export default function Page() {
  return <AssistantScreen />;
}
