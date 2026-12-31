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

it("shows the account's email, read only, so its owner can check it is real", async () => {
  render(await ProfilePage());
  expect(screen.getByText("Correo de la cuenta")).toBeInTheDocument();
  expect(screen.getByText("persona@example.com")).toBeInTheDocument();
  expect(screen.queryByRole("textbox")).toBeNull();
});
