import { useId, type ReactNode } from "react";

/** One block of a card's screen. */
export function CardSection({
  title,
  value,
  muted = false,
  children,
}: {
  title: string;
  /** Its figure, across from the title. */
  value?: ReactNode;
  /** The title introduces a bigger figure below it. */
  muted?: boolean;
  children: ReactNode;
}) {
  const titleId = useId();
  return (
    <section
      aria-labelledby={titleId}
      className="hub-card @container flex min-w-0 flex-col gap-3 p-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2
          id={titleId}
          className={muted ? "text-base text-text-muted" : "text-base font-semibold"}
        >
          {title}
        </h2>
        {value ? <span className="tabular whitespace-nowrap font-bold">{value}</span> : null}
      </div>
      {children}
    </section>
  );
}

/** A label across from its amount, inside a `dl`. */
export function FigureRow({
  label,
  value,
  strong = false,
  swatch,
}: {
  label: string;
  value: ReactNode;
  strong?: boolean;
  /** Ties the row to its part of a bar. */
  swatch?: string;
}) {
  return (
    <div
      className={`flex flex-wrap items-baseline justify-between gap-x-3 text-sm ${strong ? "font-bold" : ""}`}
    >
      <dt className={strong ? "" : "text-text-muted"}>
        {swatch ? (
          <span
            aria-hidden="true"
            className={`mr-2 inline-block h-2.5 w-2.5 rounded-[3px] ${swatch}`}
          />
        ) : null}
        {label}
      </dt>
      <dd className="tabular whitespace-nowrap">{value}</dd>
    </div>
  );
}
