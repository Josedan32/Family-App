import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MemberCard } from "../finance/MemberCard";

const papa = { member_id: "1", display_name: "Papá", relationship: "Padre", photo_url: null };
const quota = { contributed_minor: 80_000, pledged_minor: 500_000, missing_minor: 420_000 };

function show(contribution?: typeof quota) {
  return render(
    <MemberCard member={papa} contribution={contribution} month="2026-12" currency="COP" />,
  );
}

describe("MemberCard", () => {
  it("shows what the member put into the open period, and what is left", () => {
    show(quota);
    expect(screen.getByText("Papá")).toBeInTheDocument();
    expect(screen.getByText("Padre")).toBeInTheDocument();
    expect(screen.getByText("Aporte de diciembre 2026")).toBeInTheDocument();
    expect(screen.getByText("$ 80.000")).toBeInTheDocument();
    expect(screen.getByText("$ 500.000")).toBeInTheDocument();
    expect(screen.getByText(/Le faltan/)).toHaveTextContent("Le faltan $ 420.000");
  });

  it("takes what is missing from the API instead of working it out", () => {
    show({ ...quota, missing_minor: 7 });
    expect(screen.getByText(/Le faltan/)).toHaveTextContent("Le faltan $ 7");
  });

  it("says when the quota is complete", () => {
    show({ contributed_minor: 500_000, pledged_minor: 500_000, missing_minor: 0 });
    expect(screen.getByText("Completó su cuota")).toBeInTheDocument();
  });

  it("does not call a member without a quota done", () => {
    show({ contributed_minor: 0, pledged_minor: 0, missing_minor: 0 });
    expect(screen.getByText("Sin cuota asignada")).toBeInTheDocument();
    expect(screen.queryByText("Completó su cuota")).toBeNull();
  });

  it("is identity alone without an open period", () => {
    const { container } = show();
    expect(screen.getByText("Papá")).toBeInTheDocument();
    expect(container).not.toHaveTextContent(/\$|Aporte|cuota/);
  });
});
