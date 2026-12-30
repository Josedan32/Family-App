import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { EffortSlider } from "../chores/EffortSlider";

describe("EffortSlider", () => {
  it("lays the ten points out in two rows of five, so all of them fit a phone", () => {
    render(<EffortSlider value={3} onChange={vi.fn()} />);
    expect(screen.getAllByRole("button", { hidden: true })).toHaveLength(10);
    expect(screen.getByRole("slider")).toHaveClass("grid", "grid-cols-5");
  });

  it("sets the points that are tapped", () => {
    const onChange = vi.fn();
    render(<EffortSlider value={3} onChange={onChange} />);
    fireEvent.click(screen.getByLabelText("10 puntos de esfuerzo"));
    expect(onChange).toHaveBeenCalledWith(10);
  });
});
