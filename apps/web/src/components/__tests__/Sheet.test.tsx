import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Sheet } from "../ui/Sheet";

/** Mirrors every real caller: an inline onClose, re-created on each render. */
function FormInSheet() {
  const [value, setValue] = useState("");
  return (
    <Sheet open onClose={() => undefined} title="Registrar aporte">
      <input aria-label="Monto" value={value} onChange={(e) => setValue(e.target.value)} />
    </Sheet>
  );
}

describe("Sheet", () => {
  it("moves focus into the dialog when it opens", () => {
    render(<FormInSheet />);
    expect(screen.getByRole("dialog")).toHaveFocus();
  });

  it("keeps focus on the field being typed in", () => {
    // Every keystroke re-renders the caller with a fresh onClose. If the sheet
    // re-focused itself on that, iOS dismissed the keyboard after one digit.
    render(<FormInSheet />);
    const input = screen.getByLabelText("Monto");
    input.focus();

    fireEvent.change(input, { target: { value: "1" } });
    fireEvent.change(input, { target: { value: "15" } });

    expect(input).toHaveFocus();
    expect(input).toHaveValue("15");
  });

  it("closes on Escape with the latest onClose", () => {
    const first = vi.fn();
    const latest = vi.fn();
    const { rerender } = render(
      <Sheet open onClose={first} title="Hoja">
        <p>contenido</p>
      </Sheet>,
    );
    rerender(
      <Sheet open onClose={latest} title="Hoja">
        <p>contenido</p>
      </Sheet>,
    );

    fireEvent.keyDown(document, { key: "Escape" });

    expect(latest).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });
});

describe("Tab inside a sheet", () => {
  function open() {
    render(
      <>
        <button>Detrás</button>
        <Sheet open onClose={() => undefined} title="Hoja">
          <input aria-label="Monto" />
          <button disabled>Apagado</button>
          <button>Guardar</button>
          <button disabled>También apagado</button>
        </Sheet>
      </>,
    );
  }

  it("goes from the last control back to the first", () => {
    open();
    screen.getByText("Guardar").focus();
    fireEvent.keyDown(screen.getByText("Guardar"), { key: "Tab" });
    expect(screen.getByRole("button", { name: "Cerrar" })).toHaveFocus();
  });

  it("goes from the first control, or the sheet itself, back to the last", () => {
    open();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Tab", shiftKey: true });
    expect(screen.getByText("Guardar")).toHaveFocus();

    screen.getByRole("button", { name: "Cerrar" }).focus();
    fireEvent.keyDown(document.activeElement!, { key: "Tab", shiftKey: true });
    expect(screen.getByText("Guardar")).toHaveFocus();
  });

  it("returns when the focus had been left behind the sheet", () => {
    open();
    screen.getByText("Detrás").focus();
    fireEvent.keyDown(screen.getByText("Detrás"), { key: "Tab" });
    expect(screen.getByRole("button", { name: "Cerrar" })).toHaveFocus();
  });
});

describe("Sheets on top of each other", () => {
  const pair = (inner: boolean, closeOuter: () => void, closeInner: () => void) => (
    <>
      <Sheet open onClose={closeOuter} title="Movimientos">
        <button>Filtros</button>
      </Sheet>
      <Sheet open={inner} onClose={closeInner} title="Filtros">
        contenido
      </Sheet>
    </>
  );

  it("close one at a time with Escape, the top one first", () => {
    const outer = vi.fn();
    const inner = vi.fn();
    const { rerender } = render(pair(true, outer, inner));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(inner).toHaveBeenCalledOnce();
    expect(outer).not.toHaveBeenCalled();

    rerender(pair(false, outer, inner));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(inner).toHaveBeenCalledOnce();
    expect(outer).toHaveBeenCalledOnce();
  });

  it("give the focus back to what opened them", () => {
    const { rerender } = render(pair(false, vi.fn(), vi.fn()));
    const opener = screen.getByRole("button", { name: "Filtros" });
    opener.focus();
    rerender(pair(true, vi.fn(), vi.fn()));
    expect(screen.getByRole("dialog", { name: "Filtros" })).toHaveFocus();
    rerender(pair(false, vi.fn(), vi.fn()));
    expect(opener).toHaveFocus();
  });

  it("give it to the sheet below when what opened them is gone", () => {
    const stack = (row: boolean, inner: boolean) => (
      <>
        <Sheet open onClose={vi.fn()} title="Movimientos">
          {row ? <button>Tinto</button> : null}
        </Sheet>
        <Sheet open={inner} onClose={vi.fn()} title="Movimiento">
          contenido
        </Sheet>
      </>
    );
    const { rerender } = render(stack(true, false));
    screen.getByRole("button", { name: "Tinto" }).focus();
    rerender(stack(true, true));
    expect(screen.getByRole("dialog", { name: "Movimiento" })).toHaveFocus();
    rerender(stack(false, false));
    expect(screen.getByRole("dialog", { name: "Movimientos" })).toHaveFocus();
  });

  it("never lay glass on glass", () => {
    render(
      <Sheet open animated stacked onClose={vi.fn()} title="Filtros">
        contenido
      </Sheet>,
    );
    expect(screen.getByRole("dialog")).not.toHaveClass("hub-glass");
  });
});

describe("Sheet closing", () => {
  function setReducedMotion(reduced: boolean) {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: reduced && query.includes("reduced-motion"),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
  }
  const sheet = (open: boolean, animated?: boolean) => (
    <Sheet open={open} onClose={() => undefined} title="Detalle" animated={animated}>
      contenido
    </Sheet>
  );

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("disappears at once by default", () => {
    const { rerender } = render(sheet(true));
    rerender(sheet(false));
    expect(screen.queryByText("contenido")).toBeNull();
  });

  it("stays until its exit ends when animated, out of reach meanwhile", () => {
    setReducedMotion(false);
    const { rerender } = render(sheet(true, true));
    rerender(sheet(false, true));

    expect(screen.getByText("contenido")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();

    act(() => void vi.advanceTimersByTime(300));
    expect(screen.queryByText("contenido")).toBeNull();
  });

  it("survives being reopened during its exit", () => {
    setReducedMotion(false);
    const { rerender } = render(sheet(true, true));
    rerender(sheet(false, true));
    act(() => void vi.advanceTimersByTime(150));
    rerender(sheet(true, true));
    act(() => void vi.advanceTimersByTime(1000));

    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("does not wait when motion is reduced", () => {
    setReducedMotion(true);
    const { rerender } = render(sheet(true, true));
    rerender(sheet(false, true));
    act(() => void vi.advanceTimersByTime(0));
    expect(screen.queryByText("contenido")).toBeNull();
  });
});

describe("Sheet focus", () => {
  it("goes round inside the dialog", () => {
    render(
      <Sheet open side onClose={() => undefined} title="Registrar">
        <button type="button">Último</button>
      </Sheet>,
    );
    const close = screen.getByRole("button", { name: "Cerrar" });
    const last = screen.getByRole("button", { name: "Último" });

    last.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(close).toHaveFocus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(last).toHaveFocus();
  });
});
