import { CATEGORY_ICONS } from "@/components/ui/categoryIcons";

export function IconPicker({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (slug: string) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium text-text-muted">Ícono</span>
      <div
        role="radiogroup"
        aria-label="Ícono"
        className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-1.5"
      >
        {CATEGORY_ICONS.map(({ slug, label, Icon }) => {
          const selected = value === slug;
          return (
            <button
              key={slug}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={label}
              title={label}
              onClick={() => onChange(slug)}
              className={`hub-press flex h-11 items-center justify-center rounded-xl border text-[1.375rem] ${
                selected
                  ? "border-brand bg-brand text-brand-contrast"
                  : "border-border bg-surface-sunken text-text-muted"
              }`}
            >
              <Icon />
            </button>
          );
        })}
      </div>
    </div>
  );
}
