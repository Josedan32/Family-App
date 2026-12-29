import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { formatMoney } from "@/lib/money";
import { financeOverview } from "@/test/financeOverview";

import { CategoryDonut } from "../personalFinance/CategoryDonut";
import { KpiRow } from "../personalFinance/KpiRow";
import { MonthlyTrend } from "../personalFinance/MonthlyTrend";
import { Panel } from "../personalFinance/Panel";

/** Amounts carry a non-breaking space, which text queries would trip over. */
const cop = (amount: number) => formatMoney(amount, "COP");
const text = (element: HTMLElement) => element.textContent ?? "";
const base = financeOverview();

describe("KpiRow", () => {
  it("shows the server's figures and what else left the account", () => {
    render(<KpiRow overview={base} />);
    const left = screen.getByRole("group", { name: "Te queda" });
    expect(text(left)).toContain(cop(3_500_000));
    expect(text(left)).toContain(`Ahorro ${cop(300_000)} · Deudas ${cop(200_000)}`);
    expect(within(left).getByTestId("kpi-amount")).not.toHaveClass("text-brand");
    expect(text(screen.getByRole("group", { name: "Ingresos" }))).toContain(cop(5_000_000));
    expect(text(screen.getByRole("group", { name: "Gastos" }))).toContain(cop(1_000_000));
  });

  it("marks a negative remainder with the accent", () => {
    render(
      <KpiRow overview={{ ...base, summary: { ...base.summary, remaining_minor: -10_000 } }} />,
    );
    expect(screen.getAllByTestId("kpi-amount")[2]).toHaveClass("text-brand");
  });

  it("holds its place while loading", () => {
    render(<KpiRow overview={undefined} />);
    expect(screen.getByRole("group", { name: "Ingresos" })).toHaveAttribute("aria-busy", "true");
  });
});

describe("CategoryDonut", () => {
  it("names every slice, with its amount and percentage", () => {
    render(<CategoryDonut overview={base} />);
    const rows = within(screen.getByRole("table")).getAllByRole("row").map(text);
    expect(rows.some((r) => r.includes("Comida") && r.includes(cop(750_000)) && /75\s?%/.test(r))).toBe(true);
    expect(rows.some((r) => r.includes("Otras") && r.includes(cop(250_000)) && /25\s?%/.test(r))).toBe(true);
    expect(text(screen.getByTestId("donut-total"))).toContain(cop(1_000_000));
  });

  it("says so when nothing was spent", () => {
    render(<CategoryDonut overview={{ ...base, categories: [] }} />);
    expect(screen.getByText("Sin gastos este mes")).toBeInTheDocument();
  });
});

describe("MonthlyTrend", () => {
  const figure = () => text(screen.getByTestId("trend-figure"));

  it("starts on the month being viewed and follows the selection", () => {
    render(<MonthlyTrend overview={base} />);
    expect(screen.getByRole("button", { name: "Septiembre 2026" })).toHaveAttribute("aria-pressed", "true");
    expect(figure()).toContain(cop(600_006));

    fireEvent.click(screen.getByRole("button", { name: "Mayo 2026" }));
    expect(screen.getByRole("button", { name: "Mayo 2026" })).toHaveAttribute("aria-pressed", "true");
    expect(figure()).toContain("Mayo 2026");
    expect(figure()).toContain(cop(600_002));
  });

  it("changes figure with the view", () => {
    render(<MonthlyTrend overview={base} />);
    expect(figure()).not.toContain(cop(4_000_006));

    fireEvent.click(screen.getByRole("radio", { name: "Comparar" }));
    expect(figure()).toContain(cop(4_000_006));
    expect(figure()).toContain(cop(600_006));

    fireEvent.click(screen.getByRole("radio", { name: "Ahorro" }));
    expect(figure()).toContain(cop(90_006));
    expect(figure()).not.toContain(cop(600_006));
  });

  it("forgets the selection when another month is opened", () => {
    const { rerender } = render(<MonthlyTrend overview={base} />);
    fireEvent.click(screen.getByRole("button", { name: "Mayo 2026" }));
    rerender(<MonthlyTrend overview={{ ...base, period: "2026-08" }} />);
    expect(screen.getByRole("button", { name: "Agosto 2026" })).toHaveAttribute("aria-pressed", "true");
  });

  it("has a table with every figure", () => {
    render(<MonthlyTrend overview={base} />);
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(7);
    expect(text(table)).toContain(cop(90_001));
  });
});

describe("Panel", () => {
  it("reserves its loaded height while loading", () => {
    render(<Panel title="Gastos" loading minHeight="18rem">contenido</Panel>);
    const panel = screen.getByRole("region", { name: "Gastos" });
    expect(panel).toHaveAttribute("aria-busy", "true");
    expect(panel).toHaveStyle({ minHeight: "18rem" });
    expect(screen.queryByText("contenido")).toBeNull();
  });

  it("fails on its own and offers a retry", () => {
    const onRetry = vi.fn();
    render(<Panel title="Gastos" error onRetry={onRetry}>contenido</Panel>);
    expect(screen.queryByText("contenido")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
