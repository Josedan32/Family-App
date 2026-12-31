import { createElement } from "react";

import { Card } from "@/components/ui/Card";
import { IconAlertTriangle, IconCheckCircle } from "@/components/ui/Icons";
import { formatDayMonthYear } from "@/lib/dates";
import { goalIcon } from "@/lib/goalIcon";

import { MoneyDisplay } from "./MoneyDisplay";
import { GoalProgress } from "./GoalProgress";

export interface Goal {
  id: string;
  name: string;
  target_amount_minor: number;
  balance_minor: number;
  progress: number;
  currency: string;
  priority: "alta" | "media" | "baja";
  target_date: string | null;
  days_remaining: number | null;
  is_overdue: boolean;
  state: "completado" | "en_progreso" | "usada";
  /** Set once the money was spent on what it was saved for. */
  used_on: string | null;
}

const PRIORITY_LABEL: Record<Goal["priority"], string> = {
  alta: "Alta",
  media: "Media",
  baja: "Baja",
};

function cardTint(goal: Goal): string {
  if (goal.state === "usada") return "var(--surface-sunken)";
  if (goal.state === "completado") return "color-mix(in srgb, var(--success) 8%, var(--surface))";
  if (goal.is_overdue) return "color-mix(in srgb, var(--danger) 8%, var(--surface))";
  return "var(--surface)";
}

function GoalDeadlineState({ goal }: { goal: Goal }) {
  // Precedence: used > goal achieved > deadline passed > "N days left".
  if (goal.state === "usada" && goal.used_on) {
    return (
      <span className="flex items-center gap-1 text-xs font-semibold text-text-muted">
        <IconCheckCircle /> Usada el {formatDayMonthYear(goal.used_on)}
      </span>
    );
  }
  if (goal.state === "completado") {
    return (
      <span className="flex items-center gap-1 text-xs font-semibold text-success">
        <IconCheckCircle /> Meta alcanzada
      </span>
    );
  }
  if (goal.is_overdue) {
    return (
      <span className="flex items-center gap-1 text-xs font-semibold text-danger">
        <IconAlertTriangle /> Plazo vencido
      </span>
    );
  }
  if (goal.days_remaining !== null) {
    return (
      <span className="tabular text-xs text-text-muted">{goal.days_remaining} días restantes</span>
    );
  }
  return null;
}

export function GoalCard({
  goal,
  titleAs: Title = "span",
  facts,
}: {
  goal: Goal;
  /** "h1" on the goal's own page, which has no other title. */
  titleAs?: "span" | "h1";
  /** What else there is to know, beside the figure where there is room. */
  facts?: React.ReactNode;
}) {
  // The API reports progress truthfully, including above 1 and, when more was
  // taken out than put in, below 0. The bar caps.
  const percent = Math.round(goal.progress * 100);
  // createElement, not <Icon />: the icon is picked from a list, not made here.
  const purpose = createElement(goalIcon(goal.name));
  return (
    <Card
      className={
        facts ? "grid gap-4 lg:grid-cols-[minmax(0,1fr)_22.5rem] lg:items-center lg:gap-8" : "h-full"
      }
      style={{ backgroundColor: cardTint(goal) }}
    >
      <div className="flex h-full min-w-0 flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex h-11 w-11 flex-none items-center justify-center rounded-xl bg-surface-sunken text-[1.375rem] text-savings">
            {purpose}
          </span>
          <Title className="min-w-[8rem] flex-1 font-bold [overflow-wrap:anywhere]">{goal.name}</Title>
          {/* A finished goal, reached or used, no longer competes for attention.
              In an open one, how much it matters is not how it is going: a late
              goal says so below. */}
          {goal.state === "en_progreso" ? (
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-semibold text-text-muted ${
                goal.is_overdue ? "bg-surface" : "bg-surface-sunken"
              }`}
            >
              Prioridad {PRIORITY_LABEL[goal.priority]}
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-baseline gap-2">
          <MoneyDisplay
            amountMinor={goal.balance_minor}
            currency={goal.currency}
            className={`font-bold ${facts ? "text-[min(2.5rem,9vw)] leading-tight" : "text-[min(1.75rem,9vw)]"} ${
              goal.state === "usada" ? "text-text-muted" : "text-savings"
            }`}
          />
          <span className="text-sm text-text-muted">
            de <MoneyDisplay amountMinor={goal.target_amount_minor} currency={goal.currency} className="text-sm" />
          </span>
        </div>
        <div className="mt-auto">
          <GoalProgress
            percent={percent}
            label={`Progreso de ${goal.name}`}
            finish={purpose}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold tabular text-text-muted">
            {goal.state === "usada" ? "Ya no cuenta como ahorro" : `${percent}% de la meta`}
          </span>
          <GoalDeadlineState goal={goal} />
        </div>
      </div>
      {facts}
    </Card>
  );
}
