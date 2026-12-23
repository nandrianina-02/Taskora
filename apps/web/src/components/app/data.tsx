"use client";

import {
  Badge,
  Button,
  EmptyState,
  Skeleton,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  cn,
  type Tone,
} from "@taskora/ui";
import {
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  RotateCcw,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import type { ApiError } from "@/lib/api";
import { usd } from "@/lib/format";
import { useErrorText } from "@/lib/hooks";

const TONES: Record<string, Tone> = {
  PAID: "success",
  AVAILABLE: "success",
  COMPLETED: "success",
  ACCEPTED: "success",
  QUALIFIED: "success",
  PROCESSED: "success",
  SUCCEEDED: "success",
  ACTIVE: "success",
  RESOLVED: "success",
  APPROVED: "success",
  OPERATIONAL: "success",
  READY: "success",
  PENDING: "warning",
  REQUESTED: "warning",
  IN_REVIEW: "warning",
  UNDER_REVIEW: "warning",
  PROCESSING: "warning",
  SUBMITTED: "warning",
  WAITING_USER: "warning",
  PENDING_APPROVAL: "warning",
  REVIEWING: "warning",
  STARTED: "info",
  TESTING: "warning",
  LIMITED: "warning",
  UNKNOWN: "warning",
  RECEIVED: "warning",
  CONTESTED: "warning",
  DISPUTED: "warning",
  REGISTERED: "info",
  CREATED: "info",
  SENT: "info",
  MEDIUM: "warning",
  DEGRADED: "warning",
  FAILED: "danger",
  REJECTED: "danger",
  REVERSED: "danger",
  REFUSED: "danger",
  BANNED: "danger",
  SUSPENDED: "danger",
  CRITICAL: "danger",
  HIGH: "danger",
  DISABLED: "danger",
  OUTAGE: "danger",
  OPEN: "info",
  WAITING_AGENT: "info",
  MAINTENANCE: "info",
};
const OVERRIDES: Record<string, Record<string, Tone>> = {
  withdrawal: { APPROVED: "info" },
  fraud: { CONFIRMED: "danger", OPEN: "warning", DISMISSED: "neutral" },
  risk: { LOW: "success" },
  dispute: { OPEN: "warning" },
  ticket: { OPEN: "warning" },
  wallet: { FROZEN: "danger" },
};

export type StatusKind =
  | "offer"
  | "partner"
  | "attempt"
  | "submission"
  | "conversion"
  | "reward"
  | "adjustment"
  | "withdrawal"
  | "payment"
  | "fraud"
  | "dispute"
  | "ticket"
  | "priority"
  | "referral"
  | "webhook"
  | "user"
  | "verification"
  | "verificationType"
  | "risk"
  | "dataRequest"
  | "wallet"
  | "dataRequestStatus";

/** Statut lisible et coloré avec retenue : la couleur confirme le mot, elle ne le remplace pas. */
export function Status({
  kind,
  value,
  className,
}: {
  kind: StatusKind;
  value: string | null | undefined;
  className?: string;
}) {
  const t = useTranslations("status");
  if (!value) return <span className="text-muted">—</span>;
  const key = `${kind}.${value}` as Parameters<typeof t>[0];
  const tone = OVERRIDES[kind]?.[value] ?? TONES[value] ?? "neutral";
  return (
    <Badge tone={tone} className={className}>
      {t.has(key) ? t(key) : value}
    </Badge>
  );
}

/** Montant en dollars. Un gain confirmé est vert ; une sortie est précédée du signe moins. */
export function Money({
  micros,
  sign,
  gain,
  className,
}: {
  micros: string | number | bigint | null | undefined;
  sign?: boolean;
  gain?: boolean;
  className?: string;
}) {
  const locale = useLocale();
  const positive =
    micros !== null && micros !== undefined && BigInt(micros) > 0n;
  return (
    <span
      className={cn(
        "tabular whitespace-nowrap",
        gain && positive ? "text-gain" : "",
        className,
      )}
    >
      {usd(micros, locale, { sign })}
    </span>
  );
}

export function ErrorState({
  error,
  onRetry,
  className,
}: {
  error: ApiError;
  onRetry?: () => void;
  className?: string;
}) {
  const t = useTranslations("common");
  const text = useErrorText();
  return (
    <div
      role="alert"
      className={cn(
        "animate-fade flex flex-col items-start gap-3 border-y border-line py-8",
        className,
      )}
    >
      <CircleAlert className="size-5 text-danger" aria-hidden="true" />
      <p className="text-sm text-ink">{text(error)}</p>
      {error.requestId ? (
        <p className="font-mono text-xs text-muted">{error.requestId}</p>
      ) : null}
      {onRetry ? (
        <Button size="sm" variant="secondary" onClick={onRetry}>
          <RotateCcw />
          {t("retry")}
        </Button>
      ) : null}
    </div>
  );
}

/** Squelette de lignes pendant un chargement : la mise en page ne saute pas à l'arrivée des données. */
export function RowsSkeleton({
  rows = 5,
  className,
}: {
  rows?: number;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col", className)} aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={index}
          className="flex items-center gap-4 border-b border-line py-4"
        >
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="ml-auto h-4 w-20" />
          <Skeleton className="h-4 w-16" />
        </div>
      ))}
    </div>
  );
}

export interface Column<T> {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  className?: string;
  align?: "right";
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading,
  error,
  onRetry,
  empty,
  onRowClick,
  pagination,
  className,
}: {
  columns: Column<T>[];
  rows: T[] | undefined;
  rowKey: (row: T) => string;
  loading?: boolean;
  error?: ApiError;
  onRetry?: () => void;
  empty?: ReactNode;
  onRowClick?: (row: T) => void;
  pagination?: {
    page: number;
    perPage: number;
    total: number;
    onPage: (page: number) => void;
  };
  className?: string;
}) {
  if (error && !rows) return <ErrorState error={error} onRetry={onRetry} />;
  if (loading && !rows) return <RowsSkeleton />;
  if (!rows?.length) return <>{empty ?? null}</>;
  return (
    <div className={className}>
      <Table>
        <THead>
          <tr>
            {columns.map((column) => (
              <TH
                key={column.key}
                className={cn(
                  column.align === "right" && "text-right",
                  column.className,
                )}
              >
                {column.header}
              </TH>
            ))}
          </tr>
        </THead>
        <TBody>
          {rows.map((row) => (
            <TR
              key={rowKey(row)}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={
                onRowClick ? "cursor-pointer hover:bg-surface" : undefined
              }
            >
              {columns.map((column) => (
                <TD
                  key={column.key}
                  className={cn(
                    column.align === "right" && "text-right",
                    column.className,
                  )}
                >
                  {column.cell(row)}
                </TD>
              ))}
            </TR>
          ))}
        </TBody>
      </Table>
      {pagination ? <Pagination {...pagination} /> : null}
    </div>
  );
}

export function Pagination({
  page,
  perPage,
  total,
  onPage,
  count = true,
}: {
  page: number;
  perPage: number;
  total: number;
  onPage: (page: number) => void;
  /** Faux quand la page affiche déjà le nombre de résultats au-dessus de la liste. */
  count?: boolean;
}) {
  const t = useTranslations("common");
  const pages = Math.max(1, Math.ceil(total / perPage));
  if (pages <= 1)
    return count ? (
      <p className="mt-4 text-[13px] text-muted">
        {t("results", { count: total })}
      </p>
    ) : null;
  return (
    <nav
      className="mt-4 flex items-center justify-between gap-4"
      aria-label={t("page", { page, pages })}
    >
      <p className="text-[13px] text-muted">
        {count ? `${t("results", { count: total })} · ` : null}
        {t("page", { page, pages })}
      </p>
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
          aria-label={t("previous")}
        >
          <ChevronLeft />
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
          aria-label={t("next")}
        >
          <ChevronRight />
        </Button>
      </div>
    </nav>
  );
}

export function Empty({
  icon,
  title,
  children,
  action,
}: {
  icon?: ReactNode;
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <EmptyState icon={icon} title={title} action={action}>
      {children}
    </EmptyState>
  );
}
