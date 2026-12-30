"use client";

const POINTS = Array.from({ length: 10 }, (_, index) => index + 1);

export function EffortSlider({
  value,
  onChange,
  disabled = false,
}: {
  value: number;
  onChange?: (points: number) => void;
  disabled?: boolean;
}) {
  function set(points: number) {
    if (disabled || !onChange) return;
    onChange(Math.min(10, Math.max(1, points)));
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
          Esfuerzo
        </span>
        <span className="flex items-baseline gap-1 text-sm">
          <span className="tabular font-bold">{value}</span>
          <span className="font-medium text-text-muted">de 10</span>
        </span>
      </div>

      {/* Two rows of five: ten in a row left the last three off a phone. They
          fill up to the chosen one, so how much is filled is the message. */}
      <div
        role="slider"
        aria-label="Puntos de esfuerzo"
        aria-valuenow={value}
        aria-valuemin={1}
        aria-valuemax={10}
        aria-disabled={disabled}
        tabIndex={disabled ? -1 : 0}
        onKeyDown={(event) => {
          if (event.key === "ArrowRight" || event.key === "ArrowUp") set(value + 1);
          if (event.key === "ArrowLeft" || event.key === "ArrowDown") set(value - 1);
        }}
        className="grid grid-cols-5 gap-2"
      >
        {POINTS.map((points) => (
          <button
            key={points}
            type="button"
            disabled={disabled}
            aria-label={`${points} punto${points === 1 ? "" : "s"} de esfuerzo`}
            onClick={() => set(points)}
            className={`tabular rounded-xl border text-sm font-semibold ${
              points <= value
                ? "border-brand bg-brand text-brand-contrast"
                : "border-border bg-surface text-text-muted"
            } ${disabled ? "" : "active:opacity-80"}`}
          >
            {points}
          </button>
        ))}
      </div>

      <div className="flex items-center justify-between text-xs text-text-muted">
        <span>Rápida</span>
        <span>Pesada</span>
      </div>
    </div>
  );
}
