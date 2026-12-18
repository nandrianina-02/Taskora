import type { ReactNode } from "react";

// La balise <html> est posée par app/[locale]/layout.tsx, qui connaît la langue.
export default function RootLayout({ children }: { children: ReactNode }) {
  return children;
}
