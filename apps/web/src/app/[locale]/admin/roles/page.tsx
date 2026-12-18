import { adminMeta } from "@/components/admin/meta";
import { RolesScreen } from "@/components/admin/screens/users";

export const generateMetadata = adminMeta("roles");

export default function Page() {
  return <RolesScreen />;
}
