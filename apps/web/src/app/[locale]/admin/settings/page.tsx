import { adminMeta } from "@/components/admin/meta";
import { SettingsScreen } from "@/components/admin/screens/settings";

export const generateMetadata = adminMeta("settings");

export default function Page() {
  return <SettingsScreen />;
}
