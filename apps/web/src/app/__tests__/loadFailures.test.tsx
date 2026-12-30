import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => "/finanzas",
  useSearchParams: () => new URLSearchParams(),
}));

import { DebtDetail } from "@/components/finance/DebtDetail";
import type { Debt } from "@/components/finance/DebtCard";
import { DebtDetailPage } from "@/components/finance/DebtDetailPage";
import type { Goal } from "@/components/finance/GoalCard";
import { GoalDetail } from "@/components/finance/GoalDetail";
import { GoalDetailPage } from "@/components/finance/GoalDetailPage";
import { MonthlySummaryCard } from "@/components/finance/MonthlySummaryCard";
import { TransactionDetailView } from "@/components/finance/TransactionDetailView";

import { MyContributions } from "../(app)/aportes/MyContributions";
import { DebtsPanel } from "../(personal)/finanzas/DebtsPanel";
import PrestamosPage from "../(personal)/finanzas/prestamos/page";
import { SavingsPanel } from "../(personal)/finanzas/SavingsPanel";
import { CardsPanel } from "../(personal)/finanzas/tarjetas/CardsPanel";
import { TransactionsPanel } from "../(personal)/finanzas/TransactionsPanel";
import { InvitesSection } from "../(app)/hogar/InvitesSection";

const noop = () => undefined;

const goal: Goal = {
  id: "g1",
  name: "Pasaporte",
  target_amount_minor: 300_000,
  balance_minor: 100_000,
  progress: 0.33,
  currency: "COP",
  priority: "alta",
  target_date: null,
  days_remaining: null,
  is_overdue: false,
  state: "en_progreso",
  used_on: null,
};

const debt: Debt = {
  id: "d1",
  name: "Libranza",
  creditor_type: "bank",
  creditor_label: "Banco",
  principal_minor: 1_000_000,
  outstanding_minor: 800_000,
  paid_total_minor: 200_000,
  annual_interest_rate: null,
  due_day: null,
  status: "active",
  currency: "COP",
  installments_total: null,
  installments_paid: null,
  installments_remaining: null,
  next_installment_on: null,
  next_installment_amount_minor: null,
  minimum_payment_minor: null,
  is_overdue: null,
  standing: "up_to_date",
  next_due_on: null,
  progress: 0.2,
};

const loan = {
  id: "l1",
  lender_member_id: "m1",
  lender_name: "Daniel",
  borrower_member_id: "m2",
  borrower_name: "Papá",
  amount_minor: 100_000,
  outstanding_minor: 60_000,
  currency: "COP",
  lent_on: "2026-09-01",
  due_on: null,
  status: "partially_paid",
  note: null,
  perspective: "lender",
};

const movement = {
  id: "t1",
  kind: "expense",
  categories: [{ id: "c1", name: "Comida" }],
  amount_minor: 50_000,
  currency: "COP",
  occurred_on: "2020-01-04",
  name: "Mercado",
  note: null,
  source: "manual",
  is_recurring: false,
  frequency: null,
  payment_method: "nequi",
};

const creditCard = {
  id: "c1",
  nickname: "Visa",
  bank_label: "Bancolombia",
  credit_limit_minor: 8_000_000,
  interest_rate_monthly_pct: 1.89,
  minimum_payment_pct: 10,
  minimum_payment_floor_minor: 50_000,
  statement_cutoff_day: 15,
  payment_due_days: 17,
  status: "active",
  currency: "COP",
  outstanding_minor: 0,
  current_cycle_balance_minor: 0,
  credit_used_ratio: 0,
  latest_statement: null,
};

const NOT_FOUND = { status: 404 };

interface View {
  name: string;
  node: ReactNode;
  /** The request under test; every other one succeeds. */
  path: RegExp;
  data: unknown;
  /** On screen only once `data` arrived. */
  shown: string | RegExp;
  /** The answer for "nothing here": a body, or a 404 on a detail page. */
  empty: unknown;
  /** `null` where an empty list has never had a message. */
  emptyText: string | null;
  /** What brings the view up when it is not there from the start. */
  open?: () => Promise<void>;
}

const VIEWS: View[] = [
  {
    name: "transactions",
    node: <TransactionsPanel kind="expense" month="2020-01" onCreate={noop} />,
    path: /\/me\/transactions\?/,
    data: { items: [movement], next_cursor: null },
    shown: "Mercado",
    empty: { items: [], next_cursor: null },
    emptyText: "No hay gastos en enero 2020.",
  },
  {
    name: "savings",
    node: <SavingsPanel onCreate={noop} />,
    path: /\/me\/savings-goals$/,
    data: [goal],
    shown: "Pasaporte",
    empty: [],
    emptyText: "Crea una meta y sigue tu progreso hacia ella.",
  },
  {
    name: "debts",
    node: <DebtsPanel onCreate={noop} />,
    path: /\/me\/debts$/,
    data: [debt],
    shown: "Libranza",
    empty: [],
    emptyText: "Registra lo que debes para llevar el saldo pendiente.",
  },
  {
    name: "loans",
    node: <PrestamosPage />,
    path: /\/loans\?/,
    data: [loan],
    shown: "Presté a Papá",
    empty: [],
    emptyText: "Aún no hay préstamos.",
  },
  {
    name: "loan payments",
    node: <PrestamosPage />,
    path: /\/loans\/l1$/,
    data: { payments: [{ id: "p1", amount_minor: 40_000, paid_on: "2026-09-10" }] },
    shown: "2026-09-10",
    empty: { payments: [] },
    emptyText: "Todavía no hay pagos.",
    open: async () => {
      fireEvent.click(await screen.findByText("Presté a Papá"));
    },
  },
  {
    name: "credit cards",
    node: <CardsPanel />,
    path: /\/me\/credit-cards$/,
    data: [creditCard],
    shown: /Ver extracto y movimientos/,
    empty: [],
    emptyText: "Aún no tienes tarjetas",
  },
  {
    name: "monthly summary",
    node: <MonthlySummaryCard endpoint="/me/monthly-summary" period="2026-09" />,
    path: /\/me\/monthly-summary/,
    data: {
      period: "2026-09",
      currency: "COP",
      income_minor: 1_000_000,
      expenses_minor: 100_000,
      saved_minor: 0,
      debt_payments_minor: 0,
      remaining_minor: 900_000,
      status: "healthy",
    },
    shown: "Saludable",
    empty: null,
    emptyText: "No hay datos para este mes.",
  },
  {
    name: "goal activity",
    node: <GoalDetail goal={goal} activityOpen />,
    path: /\/savings-goals\/g1\/entries$/,
    data: [
      {
        id: "e1",
        kind: "deposit",
        amount_minor: 5_000,
        occurred_on: "2026-09-03",
        note: null,
        currency: "COP",
      },
    ],
    shown: "2026-09-03",
    empty: [],
    emptyText: "Todavía no hay movimientos.",
  },
  {
    name: "debt payments",
    node: <DebtDetail debt={debt} onDeleted={noop} />,
    path: /\/me\/debts\/d1$/,
    data: {
      ...debt,
      payments: [
        { id: "p1", amount_minor: 5_000, paid_on: "2026-09-07", note: null, payment_method: "cash" },
      ],
    },
    shown: /2026-09-07/,
    empty: { ...debt, payments: [] },
    emptyText: "Todavía no hay pagos.",
  },
  {
    name: "goal page",
    node: <GoalDetailPage goalId="g1" />,
    path: /\/me\/savings-goals\/g1$/,
    data: goal,
    shown: "Pasaporte",
    empty: NOT_FOUND,
    emptyText: "No encontramos esta meta.",
  },
  {
    name: "debt page",
    node: <DebtDetailPage debtId="d1" />,
    path: /\/me\/debts\/d1$/,
    data: { ...debt, payments: [] },
    shown: "Libranza",
    empty: NOT_FOUND,
    emptyText: "No encontramos esta deuda.",
  },
  {
    name: "movement page",
    node: <TransactionDetailView transactionId="t1" />,
    path: /\/me\/transactions\/t1$/,
    data: movement,
    shown: "Mercado",
    empty: NOT_FOUND,
    emptyText: "No encontramos este movimiento.",
  },
  {
    name: "own contributions",
    node: <MyContributions periodId="p1" />,
    path: /\/contributions\/mine$/,
    data: [
      {
        id: "a1",
        amount_minor: 5_000,
        currency: "COP",
        paid_on: "2026-09-02",
        note: null,
        category_ids: [],
      },
    ],
    shown: "2026-09-02",
    empty: [],
    emptyText: null,
  },
  {
    name: "invites",
    node: <InvitesSection />,
    path: /\/current\/invites$/,
    data: [
      {
        id: "i1",
        code: "ABC123",
        role_granted: "teen",
        expires_at: "2099-01-01T00:00:00Z",
        max_uses: 1,
        uses: 0,
        revoked_at: null,
      },
    ],
    shown: "ABC123",
    empty: [],
    emptyText: null,
  },
];

const ERROR = "No se pudo cargar";

/** Every request succeeds except the view's own, which gives `answer()`. */
function serve(view: View, answer: () => Response) {
  const fetchMock = vi.fn(async (url: string) => {
    if (view.path.test(url)) return answer();
    return Response.json(/\/loans\?/.test(url) ? [loan] : []);
  });
  vi.stubGlobal("fetch", fetchMock);
  return () => fetchMock.mock.calls.filter(([url]) => view.path.test(url)).length;
}

function show(view: View) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>{view.node}</QueryClientProvider>);
  return client;
}

const failure = () => Response.json({ type: "internal", title: "Error" }, { status: 500 });

function expectNoEmptyMessage(view: View) {
  if (view.emptyText) expect(screen.queryByText(view.emptyText)).not.toBeInTheDocument();
}

describe.each(VIEWS)("when $name cannot load", (view) => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    act(() => onlineManager.setOnline(true));
  });

  it("says so on a server error, and Reintentar brings the data", async () => {
    let answer = failure;
    const requests = serve(view, () => answer());
    show(view);
    await view.open?.();

    expect(await screen.findByText(ERROR)).toBeInTheDocument();
    expectNoEmptyMessage(view);

    answer = () => Response.json(view.data);
    const before = requests();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));

    expect(await screen.findByText(view.shown)).toBeInTheDocument();
    expect(screen.queryByText(ERROR)).not.toBeInTheDocument();
    expect(requests()).toBeGreaterThan(before);
  });

  it("says so without a connection, and loads once it is back", async () => {
    const requests = serve(view, () => Response.json(view.data));
    if (view.open) {
      show(view);
      await screen.findByText("Presté a Papá");
      act(() => onlineManager.setOnline(false));
      await view.open();
    } else {
      onlineManager.setOnline(false);
      show(view);
    }

    expect(await screen.findByText(ERROR)).toBeInTheDocument();
    expectNoEmptyMessage(view);
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(screen.getByText(ERROR)).toBeInTheDocument();
    expect(requests()).toBe(0);

    act(() => onlineManager.setOnline(true));
    expect(await screen.findByText(view.shown)).toBeInTheDocument();
    expect(screen.queryByText(ERROR)).not.toBeInTheDocument();
  });

  it("keeps the message for a real empty answer", async () => {
    const requests = serve(view, () =>
      view.empty === NOT_FOUND
        ? Response.json({ type: "not_found", title: "No existe" }, { status: 404 })
        : Response.json(view.empty),
    );
    show(view);
    await view.open?.();

    if (view.emptyText) expect(await screen.findByText(view.emptyText)).toBeInTheDocument();
    else await waitFor(() => expect(requests()).toBe(1));
    await act(async () => undefined);
    expect(screen.queryByText(ERROR)).not.toBeInTheDocument();
  });

  it("keeps showing what it had when a reload fails", async () => {
    let answer = () => Response.json(view.data);
    const requests = serve(view, () => answer());
    const client = show(view);
    await view.open?.();
    await screen.findByText(view.shown);

    answer = failure;
    await act(() => client.invalidateQueries());

    expect(requests()).toBeGreaterThan(1);
    expect(screen.getByText(view.shown)).toBeInTheDocument();
    expect(screen.queryByText(ERROR)).not.toBeInTheDocument();
  });
});

it("keeps the credit cards link when the debts cannot load", async () => {
  const debts = VIEWS.find((view) => view.name === "debts")!;
  serve(debts, failure);
  show(debts);
  await screen.findByText(ERROR);
  expect(screen.getByRole("link", { name: /Tarjetas de crédito/ })).toHaveAttribute(
    "href",
    "/finanzas/tarjetas",
  );
});

it("shows the monthly summary's failure on a phone, where it starts collapsed", async () => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: noop,
    removeEventListener: noop,
  }));
  const summary = VIEWS.find((view) => view.name === "monthly summary")!;
  serve(summary, failure);
  show(summary);
  expect(await screen.findByText(ERROR)).toBeInTheDocument();
  vi.unstubAllGlobals();
});
