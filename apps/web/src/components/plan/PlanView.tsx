"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { BudgetsCard } from "@/components/personalFinance/BudgetsCard";
import { PageTitle } from "@/components/personalFinance/PageTitle";
import { QuickEntry } from "@/components/personalFinance/QuickEntry";
import { useFinanceOverview } from "@/components/personalFinance/useFinanceOverview";
import { useViewedMonth } from "@/components/personalFinance/useViewedMonth";
import { IconPlus, IconSliders } from "@/components/ui/Icons";
import { LoadError } from "@/components/ui/LoadError";
import { Segmented } from "@/components/ui/Segmented";
import { Sheet } from "@/components/ui/Sheet";
import { monthLabel } from "@/lib/months";
import { addressWith, useEntryPanel } from "@/lib/urlPanel";

import { LineDetail, Unplanned } from "./LineDetail";
import { LineForm } from "./LineForm";
import { Organize } from "./Organize";
import { PayLine } from "./PaySheet";
import { PlanSectionCard, UnplannedCard } from "./PlanList";
import { PlanBreakdown, PlanSummary } from "./PlanSummary";
import { capitalize, monthName, VERB } from "./planText";
import { StartPlan } from "./StartPlan";
import { usePlan, type MonthPlan, type PlanLine, type PlanSection } from "./usePlan";

const VIEWS = [
  { value: "plan", label: "Mi mes" },
  { value: "categorias", label: "Por categoría" },
] as const;

type Panel =
  | { show: "line" | "pay" | "edit"; line: PlanLine; section: PlanSection }
  | { show: "add"; section: PlanSection }
  | { show: "unplanned" | "organize" };

function titleOf(panel: Panel): string {
  switch (panel.show) {
    case "line":
      return panel.line.name;
    case "pay": {
      const { kind } = panel.section;
      if (kind === "income") return panel.line.name;
      return `${kind === "spend" ? "Pagar" : VERB[kind]} ${kind === "save" ? "a " : ""}${panel.line.name}`;
    }
    case "edit":
      return `Editar ${panel.line.name}`;
    case "add":
      return "Agregar al plan";
    case "unplanned":
      return "Sin presupuesto";
    case "organize":
      return "Organizar";
  }
}

const keyOf = (panel: Panel) =>
  [
    panel.show, "line" in panel && panel.line.key, "section" in panel && panel.section.id,
  ].join();

/** The line as it is now: its sheet stays open while something changes in it. */
const current = (plan: MonthPlan, line: PlanLine) =>
  plan.sections.flatMap(({ lines }) => lines).find(({ key }) => key === line.key) ?? line;

function Month({ plan, open }: { plan: MonthPlan; open: (panel: Panel) => void }) {
  const ahead = plan.period > plan.today.slice(0, 7);
  return (
    <div data-tour="budgets.plan" className="flex flex-col gap-4">
      {ahead ? (
        <p className="rounded-xl bg-brand-tint px-3.5 py-3 text-sm">
          <b>{capitalize(monthName(plan.period))} se armó solo</b> con lo que se repite. Si cambias
          algo, escoges si es solo para este mes o de aquí en adelante.
        </p>
      ) : null}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22.5rem] xl:items-start">
        <div className="flex min-w-0 flex-col gap-4 xl:sticky xl:top-0 xl:order-2">
          <PlanSummary plan={plan} />
          <div className="hidden xl:block">
            <PlanBreakdown plan={plan} />
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <UnplannedCard plan={plan} onOpen={() => open({ show: "unplanned" })} />
          {plan.sections.map((section) => (
            <PlanSectionCard
              key={section.id}
              section={section}
              plan={plan}
              onOpen={(line) => open({ show: "line", line, section })}
              onPay={(line) => open({ show: "pay", line, section })}
              onAdd={() => open({ show: "add", section })}
            />
          ))}
          <div className="xl:hidden">
            <PlanBreakdown plan={plan} />
          </div>
        </div>
      </div>
    </div>
  );
}

export function PlanView({ thisMonth, currency }: { thisMonth: string; currency: string }) {
  const [month, setMonth] = useViewedMonth(thisMonth);
  const byCategory = useSearchParams().get("vista") === "categorias";
  const overview = useFinanceOverview(month);
  const query = usePlan(month);
  const plan = query.data;
  const entry = useEntryPanel();
  const [panel, setPanel] = useState<Panel | null>(null);
  // What was in the sheet stays in it while it slides out.
  const [shown, setShown] = useState<Panel | null>(null);
  if (panel && panel !== shown) setShown(panel);
  const close = () => setPanel(null);

  const body = (content: Panel, on: MonthPlan) => {
    switch (content.show) {
      case "line": {
        const line = current(on, content.line);
        return (
          <LineDetail
            line={line}
            kind={content.section.kind}
            plan={on}
            onEdit={() => setPanel({ ...content, line, show: "edit" })}
            onPay={() => setPanel({ ...content, line, show: "pay" })}
          />
        );
      }
      case "pay":
        return <PayLine line={content.line} kind={content.section.kind} plan={on} onDone={close} />;
      case "edit":
        return <LineForm plan={on} section={content.section} line={content.line} onDone={close} />;
      case "add":
        return <LineForm plan={on} section={content.section} onDone={close} />;
      case "unplanned":
        return <Unplanned plan={on} />;
      case "organize":
        return <Organize sections={on.sections} onDone={close} />;
    }
  };

  const button =
    "hub-press min-h-[44px] flex-none items-center gap-2 rounded-xl border border-border bg-surface px-4 text-sm font-semibold";
  return (
    <>
      <div className="hub-dense flex flex-col gap-4">
        <PageTitle
          title="Presupuesto"
          month={month}
          onMonth={setMonth}
          action={
            <>
              <button type="button" onClick={entry.show} className={`hidden md:flex ${button}`}>
                <IconPlus />
                Nuevo movimiento
              </button>
              <button
                type="button"
                data-tour="budgets.categories"
                disabled={!plan}
                onClick={() => setPanel({ show: "organize" })}
                className={`flex ${button}`}
              >
                <IconSliders />
                Organizar
              </button>
            </>
          }
        />
        <div className="w-full sm:max-w-[22.5rem]">
          <Segmented
            label="Vista"
            options={VIEWS}
            value={byCategory ? "categorias" : "plan"}
            onChange={(view) =>
              window.history.replaceState(
                null, "", addressWith({ vista: view === "plan" ? null : view }),
              )
            }
          />
        </div>
        {byCategory ? (
          <BudgetsCard
            overview={overview.data}
            error={overview.isError}
            onRetry={() => void overview.refetch()}
            month={month}
          />
        ) : query.isError && !plan ? (
          <LoadError onRetry={() => void query.refetch()} />
        ) : !plan ? (
          <div aria-busy="true" className="flex flex-col gap-4">
            <div className="h-40 animate-pulse rounded-2xl bg-surface-sunken" />
            <div className="h-64 animate-pulse rounded-2xl bg-surface-sunken" />
          </div>
        ) : plan.starts_month === null ? (
          <StartPlan key={month} month={month} currency={plan.currency} />
        ) : plan.starts_month > month ? (
          <div className="hub-card flex flex-col items-center gap-3 px-5 py-10 text-center">
            <p className="text-text-muted">
              Tu plan empieza en {monthLabel(plan.starts_month).toLowerCase()}.
            </p>
            <button
              type="button"
              onClick={() => setMonth(plan.starts_month!)}
              className="hub-press min-h-11 text-sm font-semibold text-brand"
            >
              Ir a {monthName(plan.starts_month)}
            </button>
          </div>
        ) : (
          <Month plan={plan} open={setPanel} />
        )}
      </div>

      <Sheet animated side open={panel !== null} onClose={close} title={shown ? titleOf(shown) : ""}>
        {shown && plan ? <div key={keyOf(shown)}>{body(shown, plan)}</div> : null}
      </Sheet>
      <Sheet animated side open={entry.open} onClose={entry.hide} title="Nuevo movimiento">
        <QuickEntry
          month={month}
          currency={currency}
          usage={overview.data?.category_usage ?? []}
          onSaved={entry.hide}
        />
      </Sheet>
    </>
  );
}
