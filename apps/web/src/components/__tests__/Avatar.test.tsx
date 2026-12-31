import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Avatar, avatarColorIndex, avatarInitials } from "../ui/Avatar";

describe("avatarInitials", () => {
  it("takes the first letter of the first and last name", () => {
    expect(avatarInitials("Daniel Hernández")).toBe("DH");
  });

  it("falls back to a single initial for a one-word name", () => {
    expect(avatarInitials("Hermano")).toBe("H");
  });

  it("returns a placeholder for an empty name", () => {
    expect(avatarInitials("   ")).toBe("?");
  });
});

describe("avatarColorIndex", () => {
  it("is deterministic for the same seed", () => {
    expect(avatarColorIndex("member-1")).toBe(avatarColorIndex("member-1"));
  });

  it("stays within the palette range", () => {
    for (const seed of ["a", "member-1", "Daniel", ""]) {
      const index = avatarColorIndex(seed);
      expect(index).toBeGreaterThanOrEqual(1);
      expect(index).toBeLessThanOrEqual(8);
    }
  });

  it("usually differs between different seeds", () => {
    expect(avatarColorIndex("member-1")).not.toBe(avatarColorIndex("member-2"));
  });
});

describe("Avatar", () => {
  it.each(["jpeg", "png", "webp"])("renders a %s photo", (kind) => {
    const photo = `data:image/${kind};base64,abc123`;
    const { container } = render(<Avatar displayName="Daniel" photoUrl={photo} />);
    expect(container.querySelector("img")).toHaveAttribute("src", photo);
  });

  it.each([
    "https://example.com/d.jpg",
    "/d.jpg",
    "data:image/svg+xml;base64,abc123",
    "data:text/html;base64,abc123",
    "texto",
  ])("renders initials instead of asking for %s", (stored) => {
    const { container } = render(<Avatar displayName="Daniel" photoUrl={stored} />);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("D")).toBeInTheDocument();
  });

  it("renders initials when the photo does not load, and tries a new one", () => {
    const { container, rerender } = render(
      <Avatar displayName="Daniel" photoUrl="data:image/jpeg;base64,broken" />,
    );
    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("D")).toBeInTheDocument();

    rerender(<Avatar displayName="Daniel" photoUrl="data:image/jpeg;base64,good" />);
    expect(container.querySelector("img")).toHaveAttribute("src", "data:image/jpeg;base64,good");
  });

  it("renders initials when the photo had failed before React woke up", () => {
    const complete = vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
    const { container } = render(
      <Avatar displayName="Daniel" photoUrl="data:image/jpeg;base64,broken" />,
    );
    expect(container.querySelector("img")).toBeNull();
    complete.mockRestore();
  });

  it("renders initials when there is no photo", () => {
    render(<Avatar displayName="Mamá Hernández" photoUrl={null} />);
    expect(screen.getByText("MH")).toBeInTheDocument();
  });

  it("colors the same seed the same way across renders", () => {
    const { container: a } = render(
      <Avatar displayName="Daniel" photoUrl={null} seed="member-1" />,
    );
    const { container: b } = render(
      <Avatar displayName="Daniel" photoUrl={null} seed="member-1" />,
    );
    expect(a.firstElementChild?.getAttribute("style")).toBe(
      b.firstElementChild?.getAttribute("style"),
    );
  });
});
