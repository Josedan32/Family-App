"use client";

import Link from "next/link";

import { IconUser, IconUsers } from "@/components/ui/Icons";
import type { Space } from "@/lib/navigation";
import { useLocate } from "@/lib/useLocate";
import { useModules } from "@/lib/useModules";

const SPACES = [
  { id: "personal", label: "Personal", href: "/personal/finanzas", Icon: IconUser },
  { id: "family", label: "Familia", href: "/", Icon: IconUsers },
] as const satisfies readonly { id: Space; label: string; href: string; Icon: unknown }[];

/** Render it only for a member whose personal hub is open. */
export function SpaceSwitcher({
  compact = false,
}: {
  /** Icons stacked, for the collapsed sidebar. */
  compact?: boolean;
}) {
  const { space: active } = useLocate();
  // With the finances off, the personal space opens on the first module left.
  const firstPersonal = useModules("personal")[0]?.href;
  return (
    <nav
      aria-label="Cambiar entre Personal y Familia"
      className={`inline-flex border border-border bg-bg p-0.5 ${
        compact ? "flex-col rounded-2xl" : "rounded-full md:flex md:w-full"
      }`}
    >
      {SPACES.map((space) => {
        const current = active === space.id;
        return (
          <Link
            key={space.id}
            href={(space.id === "personal" && firstPersonal) || space.href}
            aria-current={current ? "true" : undefined}
            title={compact ? space.label : undefined}
            className={`hub-press flex min-h-[44px] items-center justify-center text-sm font-semibold ${
              compact ? "w-11 rounded-xl" : "rounded-full px-[min(1rem,4.5vw)] md:flex-1"
            } ${current ? "bg-surface-sunken text-text shadow-sm" : "text-text-muted"}`}
          >
            {compact ? (
              <>
                <space.Icon className="text-[1.375rem]" />
                <span className="sr-only">{space.label}</span>
              </>
            ) : (
              space.label
            )}
          </Link>
        );
      })}
    </nav>
  );
}
