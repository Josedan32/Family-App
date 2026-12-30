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
  const summary = (over: Partial<typeof base.summary>) => ({
    ...base, summary: { ...base.summary, ...over },
  });
  const card = () => screen.getByRole("region", { name: "Te queda este mes" });
  const amounts = () => screen.getAllByTestId("kpi-amount").map(text);
  const parts = (container: HTMLElement) =>
    [...container.querySelectorAll<HTMLElement>("[data-part]")].map((part) => [
      part.dataset.part, part.style.flexGrow,
    ]);

  it("leads with what is left, then what came in and what went out", () => {
    render(<KpiRow overview={base} />);
    expect(amounts()).toEqual([
      cop(3_500_000), cop(5_000_000), `−${cop(1_000_000)}`, `−${cop(300_000)}`, `−${cop(200_000)}`,
    ]);
    expect(within(card()).getAllByRole("term").map(text)).toEqual([
      "Entró", "Gastos", "Ahorro", "Deudas y tarjetas",
    ]);
    expect(screen.getAllByTestId("kpi-amount")[0]).not.toHaveClass("text-danger");
  });

  it("does not take nothing away", () => {
    render(<KpiRow overview={summary({ saved_minor: 0 })} />);
    expect(amounts()[3]).toBe(cop(0));
  });

  it.each([
    ["healthy", "Saludable"],
    ["tight", "Ajustado"],
    ["overspent", "En descubierto"],
  ] as const)("says how the month is going with a drawing and a word (%s)", (status, label) => {
    render(<KpiRow overview={summary({ status })} />);
    expect(within(card()).getByText(label).querySelector("svg")).toBeInTheDocument();
  });

  it("splits the bar with the server's amounts, for the eyes only", () => {
    const { container } = render(<KpiRow overview={base} />);
    expect(parts(container)).toEqual([
      ["expenses", "1000000"], ["saved", "300000"], ["debts", "200000"], ["left", "3500000"],
    ]);
    expect(container.querySelector("[data-part]")!.closest("[aria-hidden='true']")).not.toBeNull();
  });

  it.each([0, -10_000])("leaves nothing in the bar when nothing is left (%i)", (remaining_minor) => {
    const { container } = render(<KpiRow overview={summary({ remaining_minor })} />);
    expect(parts(container).map(([part]) => part)).toEqual(["expenses", "saved", "debts"]);
  });

  it("marks a negative remainder as a problem", () => {
    render(<KpiRow overview={summary({ remaining_minor: -10_000 })} />);
    expect(screen.getAllByTestId("kpi-amount")[0]).toHaveClass("text-danger");
  });

  it.each([
    [1_589_800, "text-[2.5rem]"],
    [999_999_999, "text-[1.75rem]"],
    [-123_456_789, "text-[1.75rem]"],
  ])("shrinks a long amount instead of cutting it (%i)", (remaining_minor, size) => {
    render(<KpiRow overview={summary({ remaining_minor })} />);
    expect(screen.getAllByTestId("kpi-amount")[0]).toHaveClass(size);
    expect(screen.getAllByTestId("kpi-amount")[0]).not.toHaveClass("truncate");
  });

  it("explains where the figure comes from", () => {
    render(<KpiRow overview={base} />);
    fireEvent.click(screen.getByRole("button", { name: "Cómo se calcula" }));
    const sheet = text(screen.getByRole("dialog", { name: "Cómo se calcula" }));
    for (const sentence of [
      "Lo que entró, menos gastos, ahorro y pagos de deudas, es lo que te queda.",
      "Lo que registraste este mes y tus aportes al hogar.",
      "No resta al comprar, sino cuando pagas la tarjeta.",
      "te queda al menos el 10 % de lo que entró",
    ]) {
      expect(sheet.replace(/\u00a0/g, " ")).toContain(sentence);
    }
  });

  it("holds its place while loading", () => {
    render(<KpiRow overview={undefined} />);
    expect(card()).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByTestId("kpi-amount")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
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
