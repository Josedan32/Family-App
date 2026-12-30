import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CardForm } from "@/components/creditCards/CardForm";
import { PurchaseForm } from "@/components/creditCards/PurchaseForm";
import { DebtForm } from "@/components/finance/DebtForm";
import { TransactionForm } from "@/components/finance/TransactionForm";
import type { CreditCard } from "@/lib/creditCards";

let searchParams = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => searchParams,
  usePathname: () => "/",
}));

import { ProfileForm } from "../(app)/ajustes/perfil/ProfileForm";
import FinanzasPage from "../(personal)/finanzas/page";
import { NewExpenseButton } from "../(app)/hogar/gastos/NewExpenseButton";
import { MemberList } from "../(app)/hogar/MemberList";
import { ChoreAdminClient } from "../(app)/tareas/admin/ChoreAdminClient";
import { EffortAdjustmentForm } from "../(app)/tareas/admin/EffortAdjustmentForm";
import RegistroPage from "../(auth)/registro/page";
import OnboardingPage from "../(onboarding)/onboarding/hogar/page";

const card = { id: "c1", currency: "COP", statement_cutoff_day: 15 } as CreditCard;
const profile = { display_name: "Daniel", photo_url: null, birth_date: null, age: null };
const member = {
  id: "m1",
  display_name: "Papá",
  photo_url: null,
  relationship: null,
  role: "adult",
  status: "active",
  age: null,
};
const noop = () => undefined;

function show(node: ReactNode) {
  render(<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>);
}

/** Each number is the `max_length` of the matching Pydantic field. */
const FIELDS: [string, ReactNode, string | RegExp, number, (() => void)?][] = [
  ["transaction", <TransactionForm key="t" kind="expense" currency="COP" onDone={noop} />, "Nombre (opcional)", 120],
  ["debt", <DebtForm key="d" onDone={noop} />, "Nombre", 120],
  ["creditor", <DebtForm key="d" onDone={noop} />, "Acreedor", 120],
  ["card", <CardForm key="c" onDone={noop} />, "Nombre", 120],
  ["bank", <CardForm key="c" onDone={noop} />, "Banco", 120],
  ["purchase", <PurchaseForm key="p" card={card} onDone={noop} />, "Descripción", 200],
  ["profile", <ProfileForm key="f" initial={profile} />, "Nombre", 120],
  ["register", <RegistroPage key="r" />, "Nombre", 120],
  ["household", <OnboardingPage key="o" />, "Nombre del hogar", 120],
  ["adjustment", <EffortAdjustmentForm key="e" members={[]} />, "Motivo", 500],
  [
    "relationship",
    <MemberList key="m" members={[member]} isAdmin myMemberId="m2" />,
    "Parentesco",
    60,
    () => fireEvent.click(screen.getByLabelText("Editar a Papá")),
  ],
  [
    "goal",
    <FinanzasPage key="g" />,
    "Nombre",
    80,
    () => fireEvent.click(screen.getByLabelText("Crear una meta")),
  ],
  [
    "chore",
    <ChoreAdminClient key="h" chores={[]} isAdmin />,
    "Nombre",
    80,
    () => fireEvent.click(screen.getAllByRole("button")[0]),
  ],
  [
    "household expense",
    <NewExpenseButton key="n" currency="COP" potBalanceMinor={0} />,
    "Nombre (opcional)",
    120,
    () => fireEvent.click(screen.getByLabelText("Agregar gasto del hogar")),
  ],
];

describe("text fields stop at the API's limit", () => {
  beforeEach(() => {
    searchParams = new URLSearchParams("tab=savings");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json([])));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it.each(FIELDS)("%s", (_name, node, label, max, open) => {
    show(node);
    open?.();
    expect(screen.getByLabelText(label)).toHaveAttribute("maxlength", String(max));
  });

  // Cutting a pasted password would save one its owner never sees, so an
  // over-long password is refused out loud instead.
  it("refuses an over-long password instead of cutting it", () => {
    show(<RegistroPage />);
    const password = screen.getByLabelText("Contraseña");
    expect(password).not.toHaveAttribute("maxlength");
    fireEvent.change(password, { target: { value: "a".repeat(129) } });
    expect(screen.getByRole("button", { name: "Registrarme" })).toBeDisabled();
    expect(screen.getByText(/máximo 128/)).toBeInTheDocument();
    fireEvent.change(password, { target: { value: "a".repeat(128) } });
    expect(screen.getByRole("button", { name: "Registrarme" })).toBeEnabled();
  });

  it("refuses an over-long new password in the profile", () => {
    show(<ProfileForm initial={profile} />);
    const long = "a".repeat(129);
    fireEvent.change(screen.getByLabelText("Contraseña actual"), { target: { value: "x" } });
    fireEvent.change(screen.getByLabelText("Contraseña nueva"), { target: { value: long } });
    fireEvent.change(screen.getByLabelText("Confirmar contraseña nueva"), {
      target: { value: long },
    });
    fireEvent.click(screen.getByRole("button", { name: "Actualizar contraseña" }));
    expect(screen.getByRole("alert")).toHaveTextContent("máximo 128");
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
  });
});
