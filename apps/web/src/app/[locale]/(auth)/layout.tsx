import type { ReactNode } from "react";
import { AuthShell } from "@/components/auth/shell";
import { PRIVATE } from "@/lib/seo";

export const metadata = PRIVATE;

export default function AuthLayout({ children }: { children: ReactNode }) {
  return <AuthShell>{children}</AuthShell>;
}
