import { adminMeta } from "@/components/admin/meta";
import { TestimonialsScreen } from "@/components/admin/screens/content";

export const generateMetadata = adminMeta("testimonials");

export default function Page() {
  return <TestimonialsScreen />;
}
