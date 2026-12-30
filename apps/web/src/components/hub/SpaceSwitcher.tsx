"use client";

import Link from "next/link";

import type { Space } from "@/lib/navigation";
import { useLocate } from "@/lib/useLocate";

const SPACES: { id: Space; label: string; href: string }[] = [
  { id: "personal", label: "Personal", href: "/personal/finanzas" },
  { id: "family", label: "Familia", href: "/" },
];

/** Render it only for a member whose personal hub is open. */
export function SpaceSwitcher() {
  const { space: active } = useLocate();
  return (
    <nav
      aria-label="Cambiar de espacio"
      className="inline-flex rounded-full border border-border bg-bg p-0.5"
    >
      {SPACES.map((space) => (
        <Link
          key={space.id}
          href={space.href}
          aria-current={active === space.id ? "true" : undefined}
          className={`hub-press flex min-h-[44px] items-center rounded-full px-[min(1rem,4.5vw)] text-sm font-semibold ${
            active === space.id ? "bg-surface text-text shadow-sm" : "text-text-muted"
          }`}
        >
          {space.label}
        </Link>
      ))}
    </nav>
  );
}
