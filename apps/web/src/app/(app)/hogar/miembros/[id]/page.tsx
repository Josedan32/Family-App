import Link from "next/link";

import { InstallmentLine } from "@/components/finance/InstallmentLine";
import { MoneyDisplay } from "@/components/finance/MoneyDisplay";
import { PageHeader } from "@/components/layout/PageHeader";
import { PrivateBlock } from "@/components/privacy/PrivateBlock";
import { VisibilityBadge, type Level } from "@/components/privacy/VisibilityBadge";
import { Avatar } from "@/components/ui/Avatar";
import { Card } from "@/components/ui/Card";
import {
  IconChevronRight,
  IconArrowDownLeft,
  IconArrowUpRight,
  IconCreditCard,
  IconHandCoins,
  IconPiggyBank,
  type IconComponent,
} from "@/components/ui/Icons";
import { ApiError } from "@/lib/api/errors";
import { pageFetch } from "@/lib/api/server";
import { currentPeriod } from "@/lib/currentPeriod";

interface Member {
  id: string;
  display_name: string;
  relationship: string | null;
  photo_url: string | null;
  role: string;
  status: string;
  age: number | null;
}

interface HouseholdDetail {
  members: Member[];
}

interface MoneyTotal {
  period: string;
  total_minor: number;
  currency: string;
}

interface TransactionListItem {
  id: string;
  categories: { id: string; name: string }[];
  amount_minor: number;
  occurred_on: string;
  note: string | null;
}

interface TransactionList {
  items: TransactionListItem[];
  next_cursor: string | null;
}

interface SavingsSummary {
  total_balance_minor: number;
  currency: string;
}

interface SavingsGoal {
  id: string;
  name: string;
  balance_minor: number;
  currency: string;
}

interface DebtSummary {
  total_outstanding_minor: number;
  currency: string;
}

interface DebtItem {
  id: string;
  creditor_label: string;
  outstanding_minor: number;
  currency: string;
  installments_total: number | null;
  installments_paid: number | null;
  next_installment_on: string | null;
}

async function moduleData<T>(path: string): Promise<T | null> {
  try {
    return await pageFetch<T>(path);
  } catch (error) {
    // A denial is expected and normal here — it is the privacy model working.
    if (error instanceof ApiError && error.type === "not_visible") return null;
    throw error;
  }
}

/** How many movements `/members/{id}/income` and `/expenses` send at most. They
 *  do not say whether there were more. */
const MOVEMENTS_LIMIT = 50;

function Figure({
  label,
  amountMinor,
  currency,
}: {
  label: string;
  amountMinor: number;
  currency: string;
}) {
  return (
    <div className="@container flex flex-col gap-1">
      <span className="text-xs text-text-muted">{label}</span>
      {/* Sized by the card, not the screen: a twelve-figure total still fits. */}
      <MoneyDisplay
        amountMinor={amountMinor}
        currency={currency}
        className="text-[min(2.5rem,11cqw)] font-bold"
      />
    </div>
  );
}

function Nothing({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-text-muted">{children}</p>;
}

/** At the public level the API sends movements and no total. A sum of the first
 *  page would pass for the month's, so past the limit there is no figure. */
function MonthTotal({ list }: { list: TransactionList }) {
  if (list.items.length >= MOVEMENTS_LIMIT) {
    return (
      <p className="text-sm text-text-muted">
        Este mes tiene {MOVEMENTS_LIMIT} movimientos o más. Aún no podemos mostrar el total aquí.
      </p>
    );
  }
  return (
    <Figure
      label="Total del mes"
      amountMinor={list.items.reduce((sum, item) => sum + item.amount_minor, 0)}
      currency="COP"
    />
  );
}

const GLYPH: Record<string, IconComponent> = {
  Ingresos: IconArrowDownLeft,
  Gastos: IconArrowUpRight,
  Ahorros: IconPiggyBank,
  Deudas: IconHandCoins,
};

type ModuleState = "private" | "summary" | "detail";

function SummaryOrDetail({
  name,
  label,
  color,
  state,
  renderSummary,
  renderDetail,
}: {
  name: string;
  label: string;
  color: string;
  state: ModuleState;
  renderSummary: () => React.ReactNode;
  renderDetail: () => React.ReactNode;
}) {
  const level: Level = state === "private" ? "private" : state === "summary" ? "summary" : "public";
  const Glyph = GLYPH[label];

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex flex-1 items-center gap-2 text-lg font-semibold">
          <span className={color}>
            <Glyph />
          </span>
          {label}
        </h2>
        <VisibilityBadge level={level} />
      </div>
      {state === "private" ? (
        <PrivateBlock member={name} />
      ) : state === "summary" ? (
        renderSummary()
      ) : (
        renderDetail()
      )}
    </Card>
  );
}

function moduleState(data: unknown, isSummary: (value: unknown) => boolean): ModuleState {
  if (data === null) return "private";
  return isSummary(data) ? "summary" : "detail";
}

const isMoneyTotal = (value: unknown): value is MoneyTotal =>
  typeof value === "object" && value !== null && "total_minor" in value;
const isSavingsSummary = (value: unknown): value is SavingsSummary =>
  typeof value === "object" && value !== null && "total_balance_minor" in value;
const isDebtSummary = (value: unknown): value is DebtSummary =>
  typeof value === "object" && value !== null && "total_outstanding_minor" in value;

export default async function MemberProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const [household, income, expenses, savings, debts, period] = await Promise.all([
    pageFetch<HouseholdDetail>("/households/current"),
    moduleData<MoneyTotal | TransactionList>(`/members/${id}/income`),
    moduleData<MoneyTotal | TransactionList>(`/members/${id}/expenses`),
    moduleData<SavingsSummary | SavingsGoal[]>(`/members/${id}/savings`),
    moduleData<DebtSummary | DebtItem[]>(`/members/${id}/debts`),
    currentPeriod(),
  ]);

  const member = household.members.find((candidate) => candidate.id === id);
  const contribution = period?.members.find((row) => row.member_id === id);

  return (
    <div data-wide className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <div className="md:col-span-2">
        <PageHeader />
      </div>
      <div className="flex items-center gap-2 md:col-span-2">
        <Avatar
          displayName={member?.display_name ?? "—"}
          photoUrl={member?.photo_url}
          seed={id}
          size="lg"
        />
        <div>
          <h1 className="text-[1.75rem] font-bold tracking-tight">{member?.display_name ?? "—"}</h1>
          <p className="text-sm text-text-muted">
            {member?.relationship}
            {member?.age !== null && member?.age !== undefined ? ` · ${member.age} años` : ""}
          </p>
        </div>
      </div>

      <SummaryOrDetail
        name={member?.display_name ?? ""}
        label="Ingresos"
        color="text-income"
        state={moduleState(income, isMoneyTotal)}
        renderSummary={() => {
          const total = income as MoneyTotal;
          return <Figure label="Total del mes" amountMinor={total.total_minor} currency={total.currency} />;
        }}
        renderDetail={() => <MonthTotal list={income as TransactionList} />}
      />

      <SummaryOrDetail
        name={member?.display_name ?? ""}
        label="Gastos"
        color="text-expense"
        state={moduleState(expenses, isMoneyTotal)}
        renderSummary={() => {
          const total = expenses as MoneyTotal;
          return <Figure label="Total del mes" amountMinor={total.total_minor} currency={total.currency} />;
        }}
        renderDetail={() => <MonthTotal list={expenses as TransactionList} />}
      />

      <SummaryOrDetail
        name={member?.display_name ?? ""}
        label="Ahorros"
        color="text-savings"
        state={moduleState(savings, isSavingsSummary)}
        renderSummary={() => {
          const total = savings as SavingsSummary;
          return <Figure label="Total ahorrado" amountMinor={total.total_balance_minor} currency={total.currency} />;
        }}
        renderDetail={() => {
          const goals = savings as SavingsGoal[];
          if (!goals.length) return <Nothing>Aún no tiene metas de ahorro.</Nothing>;
          return (
            <ul className="flex flex-col divide-y divide-border">
              {goals.map((goal) => (
                <li key={goal.id} className="flex flex-wrap items-center justify-between gap-x-2 py-2">
                  <span className="font-semibold">{goal.name}</span>
                  <MoneyDisplay
                    amountMinor={goal.balance_minor}
                    currency={goal.currency}
                    className="font-semibold"
                  />
                </li>
              ))}
            </ul>
          );
        }}
      />

      <SummaryOrDetail
        name={member?.display_name ?? ""}
        label="Deudas"
        color="text-debt"
        state={moduleState(debts, isDebtSummary)}
        renderSummary={() => {
          const total = debts as DebtSummary;
          return <Figure label="Saldo pendiente" amountMinor={total.total_outstanding_minor} currency={total.currency} />;
        }}
        renderDetail={() => {
          const rows = debts as DebtItem[];
          if (!rows.length) return <Nothing>No tiene deudas registradas.</Nothing>;
          return (
            <ul className="flex flex-col divide-y divide-border">
              {rows.map((debt) => (
                <li key={debt.id} className="flex flex-col gap-0.5 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-x-2">
                    <span className="font-semibold">{debt.creditor_label}</span>
                    <MoneyDisplay
                      amountMinor={debt.outstanding_minor}
                      currency={debt.currency}
                      className="font-semibold text-debt"
                    />
                  </div>
                  <InstallmentLine
                    installments_paid={debt.installments_paid}
                    installments_total={debt.installments_total}
                    next_installment_on={debt.next_installment_on}
                  />
                </li>
              ))}
            </ul>
          );
        }}
      />

      <Link
        href={`/hogar/miembros/${id}/tarjetas`}
        className="hub-card flex items-center gap-2 px-4 py-4 text-base font-medium active:bg-surface-sunken"
      >
        <IconCreditCard className="flex-none text-[1.375rem] text-debt" />
        <span className="min-w-0 flex-1">Tarjetas de crédito</span>
        <IconChevronRight className="flex-none text-text-muted" />
      </Link>

      {contribution ? (
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 rounded-2xl border border-border bg-surface-sunken px-4 py-4">
          <span className="text-base font-medium">Aporte al hogar</span>
          <MoneyDisplay
            amountMinor={contribution.contributed_minor}
            currency={period!.currency}
            className="text-lg font-bold text-brand"
          />
        </div>
      ) : null}
    </div>
  );
}
