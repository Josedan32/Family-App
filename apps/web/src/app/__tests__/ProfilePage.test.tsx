import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

vi.mock("@/lib/api/server", () => ({
  pageFetch: async () => ({ id: "u1", email: "persona@example.com", display_name: "Persona" }),
}));
vi.mock("../(app)/ajustes/perfil/ProfileForm", () => ({
  // Only what the page hands it: the fields are the form's own test.
  ProfileForm: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("../(app)/ajustes/SettingsTabs", () => ({ SettingsTabs: () => null }));

import ProfilePage from "../(app)/ajustes/perfil/page";

async function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient()}>{await ProfilePage()}</QueryClientProvider>,
  );
}

it("shows the account's email, read only, so its owner can check it is real", async () => {
  await renderPage();
  expect(screen.getByText("Correo de la cuenta")).toBeInTheDocument();
  expect(screen.getByText("persona@example.com")).toBeInTheDocument();
  expect(screen.queryByRole("textbox")).toBeNull();
});

it("lets you take your data with you", async () => {
  await renderPage();
  expect(screen.getByRole("button", { name: /Descargar mis datos/ })).toBeInTheDocument();
});

it("leads to deleting the account", async () => {
  await renderPage();
  expect(screen.getByRole("link", { name: "Eliminar mi cuenta" })).toHaveAttribute(
    "href",
    "/cuenta/eliminar",
  );
});
