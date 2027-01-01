/** A round button of a short list. `pressed` left out is a plain action. */
export function Chip({
  pressed,
  dashed = false,
  onClick,
  label,
  children,
}: {
  pressed?: boolean;
  dashed?: boolean;
  onClick: () => void;
  label?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={label}
      onClick={onClick}
      className={`hub-press inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full border px-3 text-left text-sm [overflow-wrap:anywhere] md:min-h-9 ${
        pressed
          ? "border-brand bg-brand font-bold text-brand-contrast"
          : `border-border font-medium ${dashed ? "border-dashed text-brand" : "bg-surface text-text"}`
      }`}
    >
      {children}
    </button>
  );
}
