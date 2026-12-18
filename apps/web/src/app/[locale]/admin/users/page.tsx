import { adminMeta } from "@/components/admin/meta";
import { UsersScreen } from "@/components/admin/screens/users";

export const generateMetadata = adminMeta("users");

export default function Page() {
  return <UsersScreen />;
}
