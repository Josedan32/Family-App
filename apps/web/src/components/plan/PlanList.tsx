import { CategoryIcon } from "@/components/ui/CategoryIcon";
import { IconCheck, IconChevronRight, IconLock, IconPlus, IconTag } from "@/components/ui/Icons";
import { formatMoney } from "@/lib/money";

import { dayText, monthName, standing, verbFor, type Tone } from "./planText";
import type { MonthPlan, PlanLine, PlanSection } from "./usePlan";

/** Mark, name, plan, real. With room, also the day, what is missing and the action. */
const GRID =
  "grid grid-cols-[22px_minmax(0,1fr)_5.25rem_5.25rem] items-center gap-2 @min-[40rem]:grid-cols-[22px_minmax(0,1fr)_6.5rem_6.5rem_6.5rem_6rem] @min-[46rem]:grid-cols-[22px_minmax(0,1fr)_5rem_7.25rem_7.25rem_7.25rem_6.5rem]";
const WIDE = "hidden @min-[40rem]:block";
const WIDEST = "hidden @min-[46rem]:block";

export const TONE: Record<Tone, string> = {
  plain: "",
  ok: "text-success",
  near: "font-semibold text-warning",
  bad: "font-semibold text-danger",
};

function Amount({ minor, currency, className = "" }: { minor: number; currency: string; className?: string }) {
  const text = formatMoney(minor, currency);
  return (
    <span
      className={`tabular whitespace-nowrap text-right ${
        // Hundreds of millions still fit their column on a phone.
        text.length > 12 ? "text-xs @min-[40rem]:text-sm" : ""
      } ${className}`}
    >
      {text}
    </span>
  );
}

function Mark({ line, section }: { line: PlanLine; section: PlanSection }) {
  if (section.kind === "spend") {
    return (
      <span className="text-[1.375rem] text-text-muted">
        {line.is_reserved ? (
          <IconLock />
        ) : line.category ? (
          <CategoryIcon id={line.category.id} name={line.category.name} />
        ) : (
          <IconTag />
        )}
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`flex h-5 w-5 items-center justify-center rounded-full border-[1.5px] text-xs ${
        line.done
          ? "border-success bg-success text-surface"
          : line.late
            ? "border-danger"
            : "border-outline"
      }`}
    >
      {line.done ? <IconCheck /> : null}
    </span>
  );
}

function Row({
  line,
  section,
  plan,
  onOpen,
  onPay,
}: {
  line: PlanLine;
  section: PlanSection;
  plan: MonthPlan;
  onOpen: () => void;
  onPay: () => void;
}) {
  const { currency } = plan;
  const state = standing(section.kind, line, { ...plan, month: plan.period });
  const verb = verbFor(section.kind, line);
  const track = line.over_minor > 0 ? "bg-danger" : line.near ? "bg-warning" : "bg-brand";
  // On a phone the action takes the place of a real amount still at zero.
  const replaces = verb !== null && line.real_minor === 0;
  return (
    <li className={`hub-row relative min-h-[60px] border-t border-border px-4 py-2 text-sm ${GRID}`}>
      <button
        type="button"
        aria-label={`Ver ${line.name}`}
        onClick={onOpen}
        className="absolute inset-0 focus-visible:-outline-offset-2"
      />
      <Mark line={line} section={section} />
      <div className="min-w-0">
        <p className="font-medium [overflow-wrap:anywhere]">{line.name}</p>
        {section.kind === "spend" && !line.is_reserved ? (
          <span className="my-1 block h-1 overflow-hidden rounded-full bg-surface-sunken">
            <span
              className={`block h-full rounded-full ${track}`}
              style={{ width: `${Math.min(line.used_bp, 10_000) / 100}%` }}
            />
          </span>
        ) : null}
        <div className="text-xs text-text-muted">
          <p className={TONE[state.tone]}>{state.text}</p>
          {line.is_estimate ? <p>Es un estimado</p> : null}
          {line.starts_month && line.starts_month === line.ends_month ? <p>Solo este mes</p> : null}
          {line.counted_minor > 0 ? (
            <p>Incluye {formatMoney(line.counted_minor, currency)} que ya restaste arriba</p>
          ) : null}
        </div>
      </div>
      <span className={`text-right text-text-muted ${WIDEST}`}>{dayText(line)}</span>
      <Amount minor={line.planned_minor} currency={currency} />
      {line.is_reserved ? (
        <span className="text-right text-text-muted">Aparte</span>
      ) : (
        <Amount
          minor={line.real_minor}
          currency={currency}
          className={`${replaces ? WIDE : ""} ${line.done || section.kind === "spend" ? "" : "text-text-muted"}`}
        />
      )}
      <span className={`text-right ${WIDE}`}>
        {line.done || line.is_reserved || line.remaining_minor === 0 ? null : (
          <Amount minor={line.remaining_minor} currency={currency} className="text-text-muted" />
        )}
      </span>
      {verb ? (
        <button
          type="button"
          aria-label={`${verb}: ${line.name}`}
          onClick={onPay}
          className={`hub-press relative min-h-[44px] rounded-xl bg-brand-tint px-1 font-semibold text-brand md:min-h-9 ${
            replaces ? "" : WIDE
          }`}
        >
          {verb}
        </button>
      ) : null}
    </li>
  );
}

export function PlanSectionCard({
  section,
  plan,
  onOpen,
  onPay,
  onAdd,
}: {
  section: PlanSection;
  plan: MonthPlan;
  onOpen: (line: PlanLine) => void;
  onPay: (line: PlanLine) => void;
  onAdd: () => void;
}) {
  const head = "text-right text-xs text-text-muted";
  return (
    <section aria-label={section.name} className="hub-card @container overflow-hidden">
      <div className={`px-4 pb-2.5 pt-3.5 ${GRID}`}>
        <h2 className="col-span-2 text-base font-semibold [overflow-wrap:anywhere]">{section.name}</h2>
        <span className={`${head} ${WIDEST}`}>Día</span>
        <span className={head}>Plan</span>
        <span className={head}>Real</span>
        <span className={`${head} ${WIDE}`}>
          {section.kind === "spend" ? "Puedes gastar" : "Falta"}
        </span>
      </div>
      {section.lines.length > 0 ? (
        <ul>
          {section.lines.map((line) => (
            <Row
              key={line.key}
              line={line}
              section={section}
              plan={plan}
              onOpen={() => onOpen(line)}
              onPay={() => onPay(line)}
            />
          ))}
        </ul>
      ) : (
        <p className="border-t border-border px-4 py-4 text-sm text-text-muted">
          Nada en {monthName(plan.period)}.
        </p>
      )}
      <div className="flex min-h-[44px] items-center justify-between gap-2 border-t border-border px-4 text-sm">
        <button
          type="button"
          aria-label={`Agregar a ${section.name}`}
          onClick={onAdd}
          className="hub-press flex min-h-[44px] items-center gap-1.5 font-semibold text-brand"
        >
          <IconPlus />
          Agregar
        </button>
        <span className="tabular">
          <span className="text-xs text-text-muted">Total </span>
          <b>{formatMoney(section.total_minor, plan.currency)}</b>
        </span>
      </div>
    </section>
  );
}

/** Movements of the month that no line of the plan takes. */
export function UnplannedCard({ plan, onOpen }: { plan: MonthPlan; onOpen: () => void }) {
  const count = plan.unplanned.length;
  if (count === 0) return null;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="hub-card hub-row hub-press flex min-h-[60px] w-full items-center gap-3 px-4 py-2 text-left text-sm"
    >
      <IconTag className="flex-none text-[1.375rem] text-text-muted" />
      <span className="min-w-0 flex-1">
        <span className="block font-medium">Sin presupuesto</span>
        <span className="block text-xs text-text-muted">
          {count} {count === 1 ? "movimiento por ubicar" : "movimientos por ubicar"}
        </span>
      </span>
      {plan.unplanned_expenses_minor > 0 ? (
        <Amount minor={plan.unplanned_expenses_minor} currency={plan.currency} />
      ) : null}
      <IconChevronRight className="flex-none text-text-muted" />
    </button>
  );
}
