import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ConfirmButton } from "../ui/ConfirmButton";

function renderButton(onConfirm = vi.fn()) {
  render(
    <ConfirmButton
      label="Revocar"
      question="¿Revocar esta invitación?"
      confirmLabel="Sí, revocar"
      onConfirm={onConfirm}
    />,
  );
  return onConfirm;
}

describe("ConfirmButton", () => {
  it("asks before it acts", () => {
    const onConfirm = renderButton();
    fireEvent.click(screen.getByRole("button", { name: "Revocar" }));

    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByRole("group", { name: "¿Revocar esta invitación?" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "No" })).toHaveFocus();
  });

  it("acts once the answer is yes", () => {
    const onConfirm = renderButton();
    fireEvent.click(screen.getByRole("button", { name: "Revocar" }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, revocar" }));

    expect(onConfirm).toHaveBeenCalledOnce();
    expect(screen.queryByRole("group")).toBeNull();
  });

  it("goes back without acting, and returns the focus", () => {
    const onConfirm = renderButton();
    fireEvent.click(screen.getByRole("button", { name: "Revocar" }));
    fireEvent.click(screen.getByRole("button", { name: "No" }));

    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Revocar" })).toHaveFocus();
  });
});
