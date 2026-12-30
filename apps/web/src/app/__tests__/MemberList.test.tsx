import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { MemberList } from "../(app)/hogar/MemberList";

describe("MemberList", () => {
  it("keeps the birth date reminder on a line of its own", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemberList
          isAdmin
          myMemberId="m1"
          members={[
            {
              id: "m1", display_name: "Daniel", photo_url: null, relationship: "Hijo",
              role: "admin", status: "active", age: null,
            },
          ]}
        />
      </QueryClientProvider>,
    );

    const reminder = screen.getByRole("link", { name: "Agrega tu fecha de nacimiento" });
    // Beside the name it had no width left on a phone and was painted over it.
    expect(screen.getByRole("link", { name: /Hijo/ }).parentElement).not.toContainElement(reminder);
  });
});
