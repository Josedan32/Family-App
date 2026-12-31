"use client";

import { useState } from "react";

import { timeline, type TimedValue } from "@/lib/chartGeometry";
import { formatDayMonthYear, weekdayDayMonth } from "@/lib/dates";

const PLOT_HEIGHT = 128;

/** One figure over time. The last one is told until another is touched. */
export function ProgressChart({
  label,
  points,
  format,
}: {
  label: string;
  points: TimedValue[];
  format: (value: number) => string;
}) {
  const [touched, setTouched] = useState<number | null>(null);
  const places = timeline(points, PLOT_HEIGHT);
  const at = touched ?? points.length - 1;
  const values = points.map(({ value }) => value);
  const [low, high] = [Math.min(...values), Math.max(...values)];

  function touch({ currentTarget, clientX }: React.PointerEvent) {
    const { left, width } = currentTarget.getBoundingClientRect();
    const x = ((clientX - left) / width) * 100;
    const away = places.map((place) => Math.abs(place.x - x));
    setTouched(away.lastIndexOf(Math.min(...away)));
  }

  return (
    <>
      <div data-testid="point-figure" className="text-sm">
        <p className="text-text-muted">{weekdayDayMonth(points[at].day)}</p>
        <p className="tabular text-[1.375rem] font-bold leading-7">{format(points[at].value)}</p>
      </div>
      <div aria-hidden="true" className="flex flex-col gap-1">
        <div className="flex gap-3">
          <div
            data-testid="plot"
            onPointerDown={touch}
            onPointerMove={touch}
            onPointerLeave={() => setTouched(null)}
            className="min-w-0 flex-1 touch-pan-y px-2 py-3"
          >
            <div className="relative" style={{ height: PLOT_HEIGHT }}>
              <svg
                viewBox={`0 0 100 ${PLOT_HEIGHT}`}
                preserveAspectRatio="none"
                className="absolute inset-0 h-full w-full overflow-visible"
              >
                {[0, PLOT_HEIGHT].map((y) => (
                  <line
                    key={y} x1="0" x2="100" y1={y} y2={y}
                    stroke="var(--border)" vectorEffect="non-scaling-stroke"
                  />
                ))}
                <line
                  x1={places[at].x} x2={places[at].x} y1="0" y2={PLOT_HEIGHT}
                  stroke="var(--outline)" vectorEffect="non-scaling-stroke"
                />
                <polyline
                  points={places.map(({ x, y }) => `${x},${y}`).join(" ")}
                  fill="none" stroke="var(--brand)" strokeWidth="2" strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
              {places.map(({ x, y }, index) => (
                <span
                  key={index}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-brand ${
                    index === at ? "z-[1] h-4 w-4" : "h-2.5 w-2.5"
                  }`}
                  style={{ left: `${x}%`, top: y }}
                />
              ))}
            </div>
          </div>
          <div className="tabular flex flex-none flex-col justify-between py-1 text-right text-xs text-text-muted">
            <span>{low === high ? "" : format(high)}</span>
            <span>{low === high ? "" : format(low)}</span>
          </div>
        </div>
        <div className="flex justify-between text-xs text-text-muted">
          <span>{formatDayMonthYear(points[0].day)}</span>
          <span>{formatDayMonthYear(points[points.length - 1].day)}</span>
        </div>
      </div>
      {/* A table ignores the 1px width of sr-only and would widen the page. */}
      <div className="sr-only">
        <table>
          <caption>{label}</caption>
          <thead>
            <tr>
              <th scope="col">Fecha</th>
              <th scope="col">{label}</th>
            </tr>
          </thead>
          <tbody>
            {points.map(({ day, value }, index) => (
              <tr key={index}>
                <th scope="row">{formatDayMonthYear(day)}</th>
                <td>{format(value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
