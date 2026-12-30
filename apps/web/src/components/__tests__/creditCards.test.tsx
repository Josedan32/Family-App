import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeCard, makeStatement } from "@/test/creditCards";

import { CardTile } from "../creditCards/CardTile";
import { CreditPanel } from "../creditCards/CreditPanel";
import { NextStatementPanel } from "../creditCards/NextStatementPanel";
import { PaymentPanel } from "../creditCards/PaymentPanel";
import { StatementSummary } from "../creditCards/StatementSummary";

const statement = makeStatement();
const card = makeCard();
const covered = makeCard({ remaining_minimum_minor: 0 });

afterEach(cleanup);

/** The amount shown on the row a label names. */
function valueOf(label: string) {
  return screen.getByText(label, { selector: "dt" }).nextElementSibling;
}

describe("CardTile", () => {
  it("names the card, its bank and its state in words", () => {
    render(<CardTile card={card} today="2026-09-22" />);
    const tile = screen.getByRole("group", { name: "Visa del día a día" });
    expect(tile).toHaveTextContent("Banco de ejemplo");
    expect(tile).toHaveTextContent("Vence en 10 días");
    expect(tile.querySelector("svg")).not.toBeNull();
  });

  it("is focusable only when it can be selected", () => {
    const { rerender } = render(<CardTile card={card} today="2026-09-30" onSelect={() => {}} />);
    expect(screen.getByRole("group")).toHaveAttribute("tabindex", "0");
    rerender(<CardTile card={card} today="2026-09-30" />);
    expect(screen.getByRole("group")).not.toHaveAttribute("tabindex");
  });

  it("selects on click, Enter and Space", () => {
    const onSelect = vi.fn();
    render(<CardTile card={card} today="2026-09-30" onSelect={onSelect} />);
    const tile = screen.getByRole("group");
    fireEvent.click(tile);
    fireEvent.keyDown(tile, { key: "Enter" });
    fireEvent.keyDown(tile, { key: " " });
    fireEvent.keyDown(tile, { key: "a" });
    expect(onSelect).toHaveBeenCalledTimes(3);
  });

  it("marks the selected tile with aria-current only", () => {
    const { rerender } = render(<CardTile card={card} today="2026-09-30" selected />);
    expect(screen.getByRole("group")).toHaveAttribute("aria-current", "true");
    rerender(<CardTile card={card} today="2026-09-30" />);
    expect(screen.getByRole("group")).not.toHaveAttribute("aria-current");
  });
});

describe("PaymentPanel", () => {
  it("leads with what to pay, until when and the state", () => {
    render(<PaymentPanel card={card} today="2026-09-22" />);
    expect(screen.getByRole("heading", { name: "Paga antes del 2 de octubre" })).toBeInTheDocument();
    expect(screen.getByTestId("card-to-pay")).toHaveTextContent(/^\$\s184\.230$/);
    expect(screen.getByText("Vence en 10 días")).toBeInTheDocument();
  });

  it("says a payment is late, with words and an icon", () => {
    render(<PaymentPanel card={card} today="2026-10-12" />);
    expect(screen.getByRole("heading", { name: "Venció el 2 de octubre" })).toBeInTheDocument();
    expect(screen.getByText("En mora").querySelector("svg")).not.toBeNull();
  });

  it("offers to pay and to buy only when it can", () => {
    const onPay = vi.fn();
    const onBuy = vi.fn();
    const { rerender } = render(
      <PaymentPanel card={card} today="2026-09-22" onPay={onPay} onBuy={onBuy} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Registrar pago" }));
    fireEvent.click(screen.getByRole("button", { name: "Agregar compra" }));
    expect(onPay).toHaveBeenCalledTimes(1);
    expect(onBuy).toHaveBeenCalledTimes(1);
    rerender(<PaymentPanel card={card} today="2026-09-22" />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("says what is left of a payment made in part, without subtracting", () => {
    render(<PaymentPanel card={{ ...card, remaining_minimum_minor: 84_230 }} today="2026-09-22" />);
    expect(screen.getByTestId("card-to-pay")).toHaveTextContent("84.230");
    expect(screen.getByText(/Es lo que falta de un pago de/)).toHaveTextContent("184.230");
  });

  it("once paid, says so and shows what the statement still holds", () => {
    render(<PaymentPanel card={covered} today="2026-10-12" />);
    expect(screen.getByText("Pagado este mes")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Ya cubriste el pago de este mes" })).toBeInTheDocument();
    expect(screen.getByText(/Del extracto te quedan/)).toHaveTextContent("1.842.300");
  });

  it("says when nothing of the statement is owed", () => {
    render(<PaymentPanel card={{ ...covered, outstanding_minor: 0 }} today="2026-10-12" />);
    expect(screen.getByRole("heading", { name: "No debes nada de este extracto" })).toBeInTheDocument();
    expect(screen.queryByText(/Del extracto te quedan/)).not.toBeInTheDocument();
  });

  it("announces the first statement of a card that has none", () => {
    render(
      <PaymentPanel
        card={makeCard({ latest_statement: null, remaining_minimum_minor: 0 })}
        today="2026-09-22"
        onPay={() => {}}
        onBuy={() => {}}
      />,
    );
    expect(
      screen.getByRole("heading", { name: "Tu primer extracto cierra el 15 de octubre" }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("card-to-pay")).not.toBeInTheDocument();
    expect(screen.queryByText("¿Por qué este valor?")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Agregar compra" })).toBeInTheDocument();
  });

  it("explains the figure, closed at first and without the lines at zero", () => {
    const { container } = render(
      <PaymentPanel
        card={makeCard({
          latest_statement: makeStatement({ installments_due_minor: 0, fees_total_minor: 30_000 }),
        })}
        today="2026-09-22"
      />,
    );
    expect(screen.getByText("¿Por qué este valor?")).toBeInTheDocument();
    expect(container.querySelector("details")).not.toHaveAttribute("open");
    const labels = [...container.querySelectorAll("dt")].map((dt) => dt.textContent);
    expect(labels).toEqual([
      "Saldo anterior", "Compras", "Interés", "Manejo y cargos", "Pagos",
      "Total del extracto", "Pago mínimo",
    ]);
    expect(valueOf("Pagos")).toHaveTextContent(/^−\$\s400\.000$/);
    expect(valueOf("Total del extracto")).toHaveTextContent("1.842.300");
  });

  it("does not repeat the minimum when it is the whole statement", () => {
    render(
      <PaymentPanel
        card={makeCard({ latest_statement: makeStatement({ minimum_payment_minor: 1_842_300 }) })}
        today="2026-09-22"
      />,
    );
    expect(screen.queryByText("Pago mínimo")).not.toBeInTheDocument();
  });

  describe("against the bank", () => {
    const confirmed = (minimum: number, over = {}) =>
      makeCard({
        latest_statement: makeStatement({
          confirmed_minimum_minor: minimum,
          confirmed_total_minor: 1_842_300,
          confirmed_due_on: "2026-10-02",
          confirmed_at: "2026-09-20T10:00:00Z",
          ...over,
        }),
      });

    it("asks to compare an estimate", () => {
      const onCompare = vi.fn();
      render(<PaymentPanel card={card} today="2026-09-22" onCompare={onCompare} />);
      expect(screen.getByText("Estimado. ¿Es lo que dice tu banco?")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Comparar" }));
      expect(onCompare).toHaveBeenCalled();
    });

    it("only says it is an estimate when reading someone else's card", () => {
      render(<PaymentPanel card={card} today="2026-09-22" />);
      expect(screen.getByText("Valor estimado")).toBeInTheDocument();
    });

    it("says the figures match", () => {
      render(<PaymentPanel card={confirmed(184_230)} today="2026-09-22" onCompare={() => {}} />);
      expect(screen.getByText("Coincide con el extracto del banco")).toBeInTheDocument();
    });

    it.each([
      [200_000, "Tu banco cobra $ 15.770 más que el estimado."],
      [180_000, "Tu banco cobra $ 4.230 menos que el estimado."],
    ])("says the difference of a minimum of %s", (minimum, text) => {
      render(<PaymentPanel card={confirmed(minimum)} today="2026-09-22" />);
      expect(screen.getByText(text)).toBeInTheDocument();
    });

    it("says the difference in the total or in the date when the minimum matches", () => {
      const { rerender } = render(
        <PaymentPanel
          card={confirmed(184_230, { confirmed_total_minor: 1_842_301 })}
          today="2026-09-22"
        />,
      );
      expect(screen.getByText("El total de tu banco es $ 1 más que el estimado.")).toBeInTheDocument();
      rerender(
        <PaymentPanel
          card={confirmed(184_230, { confirmed_due_on: "2026-10-05" })}
          today="2026-09-22"
        />,
      );
      expect(screen.getByText("Mismo valor, con la fecha de tu banco.")).toBeInTheDocument();
    });
  });
});

describe("CreditPanel", () => {
  it("splits the limit into this month and later, with the whole debt", () => {
    render(<CreditPanel card={card} />);
    const panel = screen.getByRole("region", { name: "Cupo disponible" });
    expect(panel).toHaveTextContent("5.532.800");
    expect(valueOf("Este mes")).toHaveTextContent("184.230");
    expect(valueOf("Más adelante")).toHaveTextContent("2.282.970");
    expect(valueOf("Toda la deuda")).toHaveTextContent("2.467.200");
    expect(
      screen.getByRole("img", { name: /^Debes \$\s2\.467\.200 de un cupo de \$\s8\.000\.000$/ }),
    ).toBeInTheDocument();
  });

  it("draws each part by its own amount", () => {
    render(<CreditPanel card={card} />);
    const grow = [...screen.getByRole("img").children].map(
      (part) => (part as HTMLElement).style.flexGrow,
    );
    expect(grow).toEqual(["184230", "2282970", "5532800"]);
  });

  it("draws no part for an amount of zero or below", () => {
    render(
      <CreditPanel
        card={makeCard({ remaining_minimum_minor: 0, total_debt_minor: 9_000_000, available_minor: -1_000_000 })}
      />,
    );
    expect(screen.getByRole("img").children).toHaveLength(1);
  });
});

describe("NextStatementPanel", () => {
  it("says how much, when it closes and from when a purchase waits", () => {
    render(<NextStatementPanel card={card} />);
    const panel = screen.getByRole("region", { name: "Próximo extracto" });
    expect(panel).toHaveTextContent("624.900");
    expect(panel).toHaveTextContent(
      "Va sumando hasta el corte del 15 de octubre. Lo que compres desde el 16 de octubre pasa al siguiente.",
    );
  });
});

describe("StatementSummary", () => {
  it("shows the whole account as a receipt", () => {
    render(<StatementSummary statement={statement} currency="COP" />);
    const box = screen.getByRole("group", { name: /Extracto/ });
    expect(within(box).getByText("16 ago – 15 sep 2026")).toBeInTheDocument();
    for (const label of ["Saldo anterior", "Compras", "Cuotas del mes", "Interés cobrado", "Pagos"]) {
      expect(within(box).getByText(label)).toBeInTheDocument();
    }
    expect(within(box).getByText("Saldo del extracto")).toBeInTheDocument();
  });
});
