"use client";

import { Button } from "@taskora/ui";
import { LifeBuoy, Plus } from "lucide-react";
import NextLink from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { PageHeader } from "@/components/app/page";
import { QuickAnswers } from "@/components/member/support-help";
import { DataTable, Empty, Status } from "@/components/app/data";
import type { Tickets } from "@/lib/api-types";
import { relative } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { useSearch } from "@/lib/search";

type Row = Tickets["items"][number];

export default function SupportPage() {
  const t = useTranslations("member.support");
  const tCategory = useTranslations("ticketCategories");
  const locale = useLocale();
  const router = useRouter();
  const { page, set } = useSearch();
  const list = useApi<Tickets>(`/support/tickets?page=${page}&perPage=20`, { keep: true });

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <Button asChild>
            <NextLink href={`/${locale}/app/support/new`}>
              <Plus />
              {t("new")}
            </NextLink>
          </Button>
        }
      />
      <QuickAnswers />
      <h2 className="mb-3 font-sans text-[15px] font-semibold tracking-normal text-ink">{t("mine")}</h2>
      <DataTable<Row>
        rows={list.data?.items}
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        rowKey={(row) => row.id}
        onRowClick={(row) => router.push(`/${locale}/app/support/${row.id}`)}
        empty={<Empty icon={<LifeBuoy />} title={t("empty")} />}
        pagination={list.data ? { page: list.data.page, perPage: list.data.perPage, total: list.data.total, onPage: (next) => set({ page: next }, { keepPage: true }) } : undefined}
        columns={[
          { key: "reference", header: t("columns.reference"), cell: (row) => <span className="font-mono text-xs">{row.reference}</span>, className: "hidden sm:table-cell" },
          {
            key: "subject",
            header: t("columns.subject"),
            cell: (row) => (
              <NextLink href={`/${locale}/app/support/${row.id}`} className="font-medium text-ink hover:text-accent" onClick={(event) => event.stopPropagation()}>
                {row.subject}
              </NextLink>
            ),
          },
          { key: "category", header: t("columns.category"), cell: (row) => (tCategory.has(row.category as Parameters<typeof tCategory>[0]) ? tCategory(row.category as Parameters<typeof tCategory>[0]) : row.category), className: "hidden md:table-cell" },
          { key: "last", header: t("columns.last"), cell: (row) => relative(row.lastMessageAt, locale), className: "hidden lg:table-cell whitespace-nowrap" },
          { key: "status", header: t("columns.status"), cell: (row) => <Status kind="ticket" value={row.status} /> },
        ]}
      />
    </>
  );
}
