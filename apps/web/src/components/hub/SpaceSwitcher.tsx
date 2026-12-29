import Link from "next/link";

type Space = "personal" | "family";

const SPACES: { id: Space; label: string; href: string }[] = [
  { id: "personal", label: "Personal", href: "/personal/finanzas" },
  { id: "family", label: "Familia", href: "/" },
];

/** Render it only for the hub's owner: nobody else should learn it exists. */
export function SpaceSwitcher({ active }: { active: Space }) {
  return (
    <nav
      aria-label="Cambiar de espacio"
      className="inline-flex rounded-full border border-border bg-surface-sunken p-0.5"
    >
      {SPACES.map((space) => (
        <Link
          key={space.id}
          href={space.href}
          aria-current={active === space.id ? "true" : undefined}
          className={`hub-press flex min-h-[44px] items-center rounded-full px-4 text-sm font-semibold ${
            active === space.id ? "bg-surface text-text shadow-sm" : "text-text-muted"
          }`}
        >
          {space.label}
        </Link>
      ))}
    </nav>
  );
}
