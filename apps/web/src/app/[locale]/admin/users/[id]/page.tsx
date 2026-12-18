import { adminMeta } from "@/components/admin/meta";
import { UserScreen } from "@/components/admin/screens/users";

export const generateMetadata = adminMeta("user");

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <UserScreen id={id} />;
}
