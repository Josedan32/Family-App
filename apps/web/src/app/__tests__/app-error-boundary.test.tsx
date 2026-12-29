import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

import AppError from "../(app)/error";
import { subscribeToast } from "@/lib/toast";

describe("(app) error boundary", () => {
  afterEach(() => {
    vi.useRealTimers();
    refresh.mockClear();
  });

  it("pushes a danger toast with the error message instead of a raw crash screen", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToast(listener);

    render(<AppError error={new Error("No tienes acceso a esta información")} reset={() => {}} />);

    expect(listener).toHaveBeenCalledWith(
      expect.objectContaining({ message: "No tienes acceso a esta información", type: "danger" }),
    );
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeInTheDocument();
    unsubscribe();
  });

  it("retries by itself while the API is unavailable, without a toast each time", () => {
    vi.useFakeTimers();
    const listener = vi.fn();
    const unsubscribe = subscribeToast(listener);
    const reset = vi.fn();
    const unavailable = () => Object.assign(new Error("x"), { digest: "api-unavailable" });

    const { rerender } = render(<AppError error={unavailable()} reset={reset} />);
    expect(screen.getByText(/Conectando con el servidor/)).toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(3_000));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(reset).toHaveBeenCalledTimes(1);

    rerender(<AppError error={unavailable()} reset={reset} />);
    act(() => vi.advanceTimersByTime(3_000));
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });

  it("does not retry any other error until asked to, and then reloads its data", () => {
    vi.useFakeTimers();
    render(<AppError error={new Error("x")} reset={() => {}} />);
    act(() => vi.advanceTimersByTime(60_000));
    expect(refresh).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
