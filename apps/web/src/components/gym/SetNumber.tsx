import type { SetKind } from "@/lib/gym/routineDraft";

/** Under the number of a set that is not a working one. */
const KIND_MARK: Partial<Record<SetKind, string>> = { warmup: "Calent.", drop: "Desc." };

/** The place of a set in its exercise. It opens what else can be changed of it. */
export function SetNumber({
  position, kind, current = false, onClick,
}: {
  position: number;
  kind: SetKind;
  current?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={`Opciones de la serie ${position}`}
      onClick={onClick}
      className={`hub-press tabular flex h-12 flex-col items-center justify-center rounded-xl text-sm font-semibold ${
        current ? "bg-brand-tint text-brand" : "text-text-muted"
      }`}
    >
      <span className="underline decoration-dotted underline-offset-4">{position}</span>
      {KIND_MARK[kind] ? <span className="text-xs font-medium">{KIND_MARK[kind]}</span> : null}
    </button>
  );
}
