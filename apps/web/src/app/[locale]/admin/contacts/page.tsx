import { adminMeta } from "@/components/admin/meta";
import { ContactsScreen } from "@/components/admin/screens/support";

export const generateMetadata = adminMeta("contacts");

export default function Page() {
  return <ContactsScreen />;
}
