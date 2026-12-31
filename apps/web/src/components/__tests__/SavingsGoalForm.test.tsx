import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { SavingsGoalForm } from "../finance/SavingsGoalForm";

afterEach(cleanup);

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SavingsGoalForm onDone={() => {}} />
    </QueryClientProvider>,
  );

describe("SavingsGoalForm", () => {
  it("fills the name from a suggestion and shows the goal as it will look", () => {
    show();
    expect(screen.getByTestId("goal-preview")).toHaveTextContent("Tu nueva meta");
    fireEvent.click(screen.getByRole("button", { name: "Viaje" }));
    expect(screen.getByLabelText("Nombre")).toHaveValue("Viaje");
    expect(screen.getByTestId("goal-preview")).toHaveTextContent("Viaje");
  });
});
