import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { Segmented } from "../ui/Segmented";

const options = [
  { value: "expense", label: "Gasto" },
  { value: "income", label: "Ingreso" },
] as const;

it("announces the choice and reports a new one", () => {
  const onChange = vi.fn();
  render(<Segmented label="Tipo" options={options} value="expense" onChange={onChange} />);

  expect(screen.getByRole("radiogroup", { name: "Tipo" })).toBeInTheDocument();
  expect(screen.getByRole("radio", { name: "Gasto" })).toBeChecked();

  fireEvent.click(screen.getByRole("radio", { name: "Ingreso" }));
  expect(onChange).toHaveBeenCalledWith("income", expect.anything());
});

it("moves with the arrow keys, as a radio group must", () => {
  const onChange = vi.fn();
  render(<Segmented label="Tipo" options={options} value="expense" onChange={onChange} />);

  fireEvent.keyDown(screen.getByRole("radio", { name: "Gasto" }), { key: "ArrowRight" });

  expect(onChange).toHaveBeenCalledWith("income", expect.anything());
  expect(screen.getByRole("radio", { name: "Ingreso" })).toHaveFocus();
  // One tab stop for the whole group.
  expect(screen.getByRole("radio", { name: "Ingreso" })).toHaveAttribute("tabindex", "-1");
});
