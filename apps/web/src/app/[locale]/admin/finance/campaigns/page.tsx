import { adminMeta } from "@/components/admin/meta";
import { CampaignsScreen } from "@/components/admin/screens/finance";

export const generateMetadata = adminMeta("campaigns");

export default function Page() {
  return <CampaignsScreen />;
}
