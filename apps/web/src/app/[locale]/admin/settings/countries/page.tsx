import { adminMeta } from "@/components/admin/meta";
import { CountriesScreen } from "@/components/admin/screens/settings";

export const generateMetadata = adminMeta("countries");

export default function Page() {
  return <CountriesScreen />;
}
