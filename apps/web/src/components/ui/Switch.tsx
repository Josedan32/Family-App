"use client";

/** On or off, applied at once. The whole row can be tapped. */
export function Switch({
  label,
  checked,
  disabled = false,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex min-h-[44px] w-full items-center justify-between gap-4 text-left font-medium"
    >
      {label}
      <span
        aria-hidden="true"
        className={`flex h-7 w-12 flex-none items-center rounded-full border p-0.5 ${
          checked ? "justify-end border-brand bg-brand" : "border-outline bg-surface-sunken"
        }`}
      >
        <span className={`h-5 w-5 rounded-full ${checked ? "bg-surface" : "bg-outline"}`} />
      </span>
    </button>
  );
}
