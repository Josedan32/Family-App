import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { makeBreakdown, makeStatement } from "@/test/creditCards";

import { StatementDetail, StatementTrend } from "../creditCards/StatementCharts";

afterEach(cleanup);

const cut = (id: string, endsOn: string, total: number, confirmed: number | null = null) =>
  makeStatement({
    id, cycle_ends_on: endsOn, closing_balance_minor: total, confirmed_total_minor: confirmed,
  });

describe("StatementTrend", () => {
  const newestFirst = [
    cut("dec", "2026-12-14", 1_000, 480_000),
    cut("nov", "2026-11-14", 395_000),
    cut("oct", "2026-10-14", 430_000),
  ];

  it("starts on the latest cut-off, with the bank's total, and compares it", () => {
    render(<StatementTrend newestFirst={newestFirst} currency="COP" />);
    const figure = screen.getByTestId("statement-figure");
    expect(figure).toHaveTextContent(/Corte del 14 de diciembre/);
    expect(figure).toHaveTextContent(/480\.000/);
    expect(figure).toHaveTextContent(/85\.000 más que el anterior/);
  });

  it("shows the cut-off that is pressed", () => {
    render(<StatementTrend newestFirst={newestFirst} currency="COP" />);
    fireEvent.click(screen.getByRole("button", { name: "Corte del 14 de noviembre" }));
    expect(screen.getByTestId("statement-figure")).toHaveTextContent(
      /395\.000.*35\.000 menos que el anterior/,
    );
    fireEvent.click(screen.getByRole("button", { name: "Corte del 14 de octubre" }));
    expect(screen.getByTestId("statement-figure")).toHaveTextContent(/primer corte/);
  });

  it("keeps the last six, and needs two to show a change", () => {
    const many = Array.from({ length: 8 }, (_, i) => cut(`s${i}`, `2026-0${8 - i}-14`, 1_000));
    const { rerender } = render(<StatementTrend newestFirst={many} currency="COP" />);
    expect(
      within(screen.getByRole("group", { name: "Total de cada corte" })).getAllByRole("button"),
    ).toHaveLength(6);
    rerender(<StatementTrend newestFirst={many.slice(0, 1)} currency="COP" />);
    expect(screen.queryByText("Cómo va cambiando")).not.toBeInTheDocument();
  });
});

describe("StatementDetail", () => {
  it("splits what was bought from what the bank charged", () => {
    render(<StatementDetail breakdown={makeBreakdown()} currency="COP" />);
    expect(screen.getByText("Lo que compraste").closest("div")).toHaveTextContent(/447\.000/);
    expect(screen.getByText("Lo que cobró el banco").closest("div")).toHaveTextContent(/33\.000/);
    expect(
      screen.getByText(/Interés.*18\.000, manejo y cargos.*15\.000\. Sin contar tus pagos/),
    ).toBeInTheDocument();
  });

  it("shows four categories and the rest on request", () => {
    render(<StatementDetail breakdown={makeBreakdown()} currency="COP" />);
    const list = screen.getByRole("list", { name: "Compras por categoría" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(4);
    fireEvent.click(screen.getByRole("button", { name: "Ver las 6 categorías" }));
    expect(within(list).getAllByRole("listitem")).toHaveLength(6);
  });

  it("names a fee alone and no categories when nothing was bought", () => {
    render(
      <StatementDetail
        breakdown={makeBreakdown({
          spent_minor: 0, interest_minor: 0, bank_minor: 15_000, categories: [],
        })}
        currency="COP"
      />,
    );
    expect(screen.getByText(/^Manejo y cargos.*15\.000/)).toBeInTheDocument();
    expect(screen.queryByText("En qué se fue")).not.toBeInTheDocument();
  });

  it("says so when there is no detail", () => {
    render(<StatementDetail breakdown={null} currency="COP" />);
    expect(screen.getByText(/No hay detalle de las compras/)).toBeInTheDocument();
  });
});
