import { adminMeta } from "@/components/admin/meta";
import { ChannelsScreen } from "@/components/admin/screens/finance";

export const generateMetadata = adminMeta("channels");

export default function Page() {
  return <ChannelsScreen />;
}
