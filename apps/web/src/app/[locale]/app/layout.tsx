import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import type { ReactNode } from "react";
import { MemberShell } from "@/components/member/shell";
import { pick } from "@/lib/messages";
import { PRIVATE } from "@/lib/seo";

// Espace privé : jamais indexé (CDC 3.3), rendu côté navigateur avec la session.
export const metadata = PRIVATE;

export default async function MemberLayout({ children }: { children: ReactNode }) {
  const messages = await getMessages();
  return (
    <NextIntlClientProvider messages={pick(messages, ["meta", "common", "states", "status", "categories", "categoryHints", "levels", "ledger", "ticketCategories", "errors", "validation", "site", "auth", "member"])}>
      <MemberShell>{children}</MemberShell>
    </NextIntlClientProvider>
  );
}
