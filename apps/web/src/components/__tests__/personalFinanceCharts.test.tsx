import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { formatMoney } from "@/lib/money";
import { financeOverview } from "@/test/financeOverview";

import { CategoryBars } from "../personalFinance/CategoryBars";
import { KpiRow } from "../personalFinance/KpiRow";
import { MonthlyTrend } from "../personalFinance/MonthlyTrend";
import { Panel } from "../personalFinance/Panel";
import { SpendingCard } from "../personalFinance/SpendingCard";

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
    [1_589_800, "text-[min(2.5rem,17cqi)]"],
    [999_999_999, "text-[min(1.75rem,14cqi)]"],
    [-123_456_789, "text-[min(1.75rem,14cqi)]"],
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

const seven = {
  ...base,
  categories: ["Comida", "Bus", "Ropa", "Cine", "Salud", "Gym", "Otras"].map((name, i) => ({
    category_id: name === "Otras" ? null : name, name,
    amount_minor: 70_000 - i, share_bp: 2_000 - i * 100,
  })),
};

describe("CategoryBars", () => {
  const rows = () => within(screen.getByRole("list", { name: "Gastos por categoría" })).getAllByRole("listitem");

  it("names every category, with its amount and the server's percentage", () => {
    render(<CategoryBars overview={base} />);
    expect(rows().map(text)).toEqual([
      expect.stringMatching(/^Comida.*75\s?%$/), expect.stringMatching(/^Otras.*25\s?%$/),
    ]);
    expect(text(rows()[0])).toContain(cop(750_000));
    expect(text(screen.getByRole("region"))).toContain(cop(1_000_000));
  });

  it("draws bars as long as their share, all of one color", () => {
    const { container } = render(<CategoryBars overview={base} />);
    const bars = [...container.querySelectorAll<HTMLElement>("[data-bar]")];
    expect(bars.map((bar) => bar.style.width)).toEqual(["75%", "25%"]);
    expect(new Set(bars.map((bar) => bar.className)).size).toBe(1);
    expect(bars[0].closest("[aria-hidden='true']")).not.toBeNull();
  });

  it("shows four, and the rest right there", () => {
    render(<CategoryBars overview={seven} />);
    expect(rows()).toHaveLength(4);
    const more = screen.getByRole("button", { name: "Ver las 7 categorías" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(more);
    expect(rows()).toHaveLength(7);
    expect(screen.getByRole("button", { name: "Ver menos" })).toHaveAttribute("aria-expanded", "true");
  });

  it("says so when nothing was spent", () => {
    render(<CategoryBars overview={{ ...base, categories: [] }} />);
    expect(screen.getByText("Sin gastos este mes")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("SpendingCard", () => {
  const tab = (name: string) => screen.getByRole("tab", { name });

  it("holds both views behind two tabs", () => {
    render(<SpendingCard overview={base} />);
    expect(screen.getByRole("region", { name: "En qué se fue" })).toBeInTheDocument();
    expect(tab("Categorías")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel", { name: "Categorías" })).toHaveTextContent("Comida");
    expect(screen.queryByTestId("trend-figure")).toBeNull();

    fireEvent.click(tab("6 meses"));
    expect(screen.getByRole("tabpanel", { name: "6 meses" })).toContainElement(
      screen.getByTestId("trend-figure"),
    );
    for (const name of ["Gastos", "Comparar", "Ahorro"]) {
      expect(screen.getByRole("radio", { name })).toBeInTheDocument();
    }
    expect(screen.queryByText("Comida")).toBeNull();
  });

  it("moves between tabs with the arrows", () => {
    render(<SpendingCard overview={base} />);
    fireEvent.keyDown(tab("Categorías"), { key: "ArrowRight" });
    expect(tab("6 meses")).toHaveFocus();
    expect(tab("6 meses")).toHaveAttribute("aria-selected", "true");
  });

  it("offers a retry when it could not load", () => {
    const onRetry = vi.fn();
    render(<SpendingCard overview={undefined} error onRetry={onRetry} />);
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(onRetry).toHaveBeenCalledOnce();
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
