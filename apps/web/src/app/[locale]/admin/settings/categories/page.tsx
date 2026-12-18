import { adminMeta } from "@/components/admin/meta";
import { CategoriesScreen } from "@/components/admin/screens/settings";

export const generateMetadata = adminMeta("categories");

export default function Page() {
  return <CategoriesScreen />;
}
