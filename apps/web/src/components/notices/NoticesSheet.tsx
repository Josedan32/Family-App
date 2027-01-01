"use client";

import Link from "next/link";

import { CategoryIcon } from "@/components/ui/CategoryIcon";
import { EmptyState } from "@/components/ui/EmptyState";
import { IconCheckCircle, IconClose, IconCreditCard, IconHandCoins } from "@/components/ui/Icons";
import { LoadError } from "@/components/ui/LoadError";
import { Sheet } from "@/components/ui/Sheet";
import { formatDayMonth } from "@/lib/dates";

import { useDismissNotice, useNotices, useNoticesPanel, type Notice } from "./useNotices";

function href({ key, kind, subject_id }: Notice): string {
  if (kind === "card_payment") return `/finanzas/tarjetas/${subject_id}`;
  if (kind === "debt_installment") return `/finanzas/deudas/${subject_id}`;
  // The line of a plan, or the limit of a category.
  return `/personal/presupuestos${key.startsWith("plan_") ? "" : "?vista=categorias"}`;
}

function detail({ state, due_on, days_left }: Notice): string {
  if (state === "exceeded") return "Presupuesto superado";
  if (due_on === null || days_left === null) return "Cerca del límite del presupuesto";
  if (days_left < 0) return `En mora: venció el ${formatDayMonth(due_on)}`;
  if (days_left === 0) return "Vence hoy";
  if (days_left === 1) return "Vence mañana";
  return `Vence en ${days_left} días, el ${formatDayMonth(due_on)}`;
}

function NoticeIcon({ kind, name }: Pick<Notice, "kind" | "name">) {
  if (kind === "card_payment") return <IconCreditCard />;
  if (kind === "debt_installment") return <IconHandCoins />;
  return <CategoryIcon name={name} />;
}

function NoticeRow({ notice, onDismiss }: { notice: Notice; onDismiss: () => void }) {
  const urgent = notice.state === "overdue" || notice.state === "exceeded";
  return (
    <li className="flex items-center gap-1 border-b border-border last:border-b-0">
      <Link
        href={href(notice)}
        className="hub-press flex min-h-[64px] min-w-0 flex-1 items-center gap-3 py-2"
      >
        <span className="flex-none text-[1.375rem] text-text-muted">
          <NoticeIcon kind={notice.kind} name={notice.name} />
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="line-clamp-2 break-words font-medium">{notice.name}</span>
          <span className={`text-sm ${urgent ? "text-danger" : "text-warning"}`}>
            {detail(notice)}
          </span>
        </span>
      </Link>
      {notice.can_dismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label={`Descartar el aviso de ${notice.name}`}
          className="hub-press -mr-3 flex h-11 w-11 flex-none items-center justify-center rounded-full text-text-muted"
        >
          <IconClose />
        </button>
      ) : null}
    </li>
  );
}

/** Render it outside the header: a sheet inside `hub-glass` would be trapped. */
export function NoticesSheet() {
  const panel = useNoticesPanel();
  const notices = useNotices();
  const dismiss = useDismissNotice();

  return (
    <Sheet open={panel.open} onClose={panel.hide} title="Avisos" animated>
      {!notices.data ? (
        notices.isLoading ? (
          <div
            role="status"
            aria-label="Cargando avisos"
            className="h-32 animate-pulse rounded-xl bg-surface-sunken"
          />
        ) : (
          <LoadError onRetry={() => void notices.refetch()} />
        )
      ) : notices.data.length === 0 ? (
        <EmptyState icon={<IconCheckCircle />} message="Estás al día" />
      ) : (
        <ul>
          {notices.data.map((notice) => (
            <NoticeRow
              key={notice.key}
              notice={notice}
              onDismiss={() => dismiss.mutate(notice.key)}
            />
          ))}
        </ul>
      )}
    </Sheet>
  );
}
