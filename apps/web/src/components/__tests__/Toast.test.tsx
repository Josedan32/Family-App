import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Toast } from "../ui/Toast";
import { ToastStack } from "../ui/ToastStack";
import { dismissToast, pushToast, subscribeToast } from "@/lib/toast";

describe("Toast", () => {
  it("shows the message", () => {
    render(<Toast message="Sesión iniciada" type="success" onClose={() => {}} />);
    expect(screen.getByText("Sesión iniciada")).toBeInTheDocument();
  });

  it("uses an assertive role for danger and warning, polite otherwise", () => {
    const { rerender } = render(
      <Toast message="Algo falló" type="danger" onClose={() => {}} />,
    );
    expect(screen.getByRole("alert")).toBeInTheDocument();

    rerender(<Toast message="Listo" type="success" onClose={() => {}} />);
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("calls onClose when the close button is clicked", () => {
    const onClose = vi.fn();
    render(<Toast message="Adiós" type="info" onClose={onClose} />);
    fireEvent.click(screen.getByLabelText("Cerrar"));
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("toast bus", () => {
  it("notifies subscribers of a pushed toast", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToast(listener);
    pushToast({ message: "Hola", type: "info" });
    expect(listener).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Hola", type: "info" }),
    );
    unsubscribe();
  });

  it("defaults to info when no type is given", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToast(listener);
    pushToast({ message: "Sin tipo" });
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ type: "info" }));
    unsubscribe();
  });

  it("stops notifying after unsubscribe", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToast(listener);
    unsubscribe();
    pushToast({ message: "No debería llegar" });
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("ToastStack", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders a pushed toast and removes it on close", () => {
    render(<ToastStack />);
    act(() => pushToast({ message: "Cuenta creada", type: "success" }));
    expect(screen.getByText("Cuenta creada")).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("Cerrar"));
    expect(screen.queryByText("Cuenta creada")).toBeNull();
  });

  it("offers one action, and leaves once it is used", () => {
    const run = vi.fn();
    render(<ToastStack />);
    act(() => pushToast({ message: "Quitaste Perú", action: { label: "Deshacer", run } }));
    fireEvent.click(screen.getByRole("button", { name: "Deshacer" }));
    expect(run).toHaveBeenCalledOnce();
    expect(screen.queryByText("Quitaste Perú")).toBeNull();
  });

  it("auto-dismisses after a timeout", () => {
    vi.useFakeTimers();
    render(<ToastStack />);
    act(() => pushToast({ message: "Se cierra solo", type: "info" }));
    expect(screen.getByText("Se cierra solo")).toBeInTheDocument();

    act(() => vi.advanceTimersByTime(7000));
    expect(screen.queryByText("Se cierra solo")).toBeNull();
  });

  it("shows one notice for the same failure raised four times at once", () => {
    render(<ToastStack />);
    act(() => {
      for (let i = 0; i < 4; i++) pushToast({ message: "No se pudo cargar", type: "danger" });
    });
    expect(screen.getAllByText("No se pudo cargar")).toHaveLength(1);
  });

  it("keeps different messages, and the same one of another type, apart", () => {
    render(<ToastStack />);
    act(() => {
      pushToast({ message: "No se pudo cargar", type: "danger" });
      pushToast({ message: "No se pudo guardar", type: "danger" });
      pushToast({ message: "No se pudo guardar", type: "warning" });
    });
    expect(screen.getAllByRole("alert")).toHaveLength(3);
  });

  it("starts the time again when the notice repeats", () => {
    vi.useFakeTimers();
    render(<ToastStack />);
    act(() => pushToast({ message: "Sin conexión", type: "danger" }));
    act(() => vi.advanceTimersByTime(5000));
    act(() => pushToast({ message: "Sin conexión", type: "danger" }));
    act(() => vi.advanceTimersByTime(5000));
    expect(screen.getByText("Sin conexión")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.queryByText("Sin conexión")).toBeNull();
  });

  it("shows a repeated failure again, for its whole time, once the first was closed", () => {
    vi.useFakeTimers();
    render(<ToastStack />);
    act(() => pushToast({ message: "Sin conexión", type: "danger" }));
    act(() => vi.advanceTimersByTime(4000));
    fireEvent.click(screen.getByLabelText("Cerrar"));
    act(() => pushToast({ message: "Sin conexión", type: "danger" }));
    act(() => vi.advanceTimersByTime(4000));
    expect(screen.getByText("Sin conexión")).toBeInTheDocument();
  });

  it("never merges notices with something to do about them", () => {
    const first = vi.fn();
    const second = vi.fn();
    render(<ToastStack />);
    act(() => {
      pushToast({ message: "Movimiento borrado", action: { label: "Deshacer", run: first } });
      pushToast({ message: "Movimiento borrado", action: { label: "Deshacer", run: second } });
      pushToast({ message: "Movimiento borrado" });
    });
    expect(screen.getAllByText("Movimiento borrado")).toHaveLength(3);
    fireEvent.click(screen.getAllByRole("button", { name: "Deshacer" })[1]);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledOnce();
  });
});

describe("a notice that holds something back until it closes", () => {
  afterEach(() => vi.useRealTimers());

  it("offers two actions, and each closes it without letting go", () => {
    const [expense, undo, onClose] = [vi.fn(), vi.fn(), vi.fn()];
    render(<ToastStack />);
    const push = () =>
      act(() =>
        pushToast({
          message: "Comprado", onClose,
          action: { label: "Deshacer", run: undo },
          before: { label: "Registrar gasto", run: expense },
        }),
      );
    push();
    fireEvent.click(screen.getByRole("button", { name: "Registrar gasto" }));
    expect(screen.queryByText("Comprado")).toBeNull();
    push();
    fireEvent.click(screen.getByRole("button", { name: "Deshacer" }));
    expect(expense).toHaveBeenCalledOnce();
    expect(undo).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("tells once that it closed, by itself or by hand", () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    render(<ToastStack />);
    act(() => pushToast({ message: "Uno", onClose }));
    act(() => vi.advanceTimersByTime(7000));
    expect(onClose).toHaveBeenCalledOnce();
    act(() => pushToast({ message: "Dos", onClose }));
    fireEvent.click(screen.getByLabelText("Cerrar"));
    act(() => vi.advanceTimersByTime(7000));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("gives its place to the next one of its key, and goes when told", () => {
    const [first, second] = [vi.fn(), vi.fn()];
    render(<ToastStack />);
    act(() => pushToast({ message: "Uno", key: "lists", onClose: first }));
    act(() => pushToast({ message: "Dos", key: "lists", onClose: second }));
    expect(screen.queryByText("Uno")).toBeNull();
    expect(first).toHaveBeenCalledOnce();
    act(() => dismissToast("lists"));
    expect(screen.queryByText("Dos")).toBeNull();
    expect(second).toHaveBeenCalledOnce();
  });
});
