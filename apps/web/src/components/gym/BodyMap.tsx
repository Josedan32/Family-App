"use client";

import { BACK, FRONT, type BodySide } from "@/lib/gym/bodyMap/paths";
import type { Muscle } from "@/lib/gym/exercises";
import { SET_LEVELS } from "@/lib/gym/progress";

/** One hue, stronger with more sets. The first is a muscle at rest. Solid: some lie over others. */
const SHADES = [
  "fill-[var(--chart-neutral)]",
  "fill-[color-mix(in_oklab,var(--brand)_35%,var(--surface))]",
  "fill-[color-mix(in_oklab,var(--brand)_55%,var(--surface))]",
  "fill-[color-mix(in_oklab,var(--brand)_80%,var(--surface))]",
  "fill-brand",
];
const SWATCHES = [
  "bg-[var(--chart-neutral)]", "bg-brand/35", "bg-brand/55", "bg-brand/80", "bg-brand",
];

export function LevelSwatch({ level }: { level: number }) {
  return <span aria-hidden="true" className={`h-3 w-3 flex-none rounded-full ${SWATCHES[level]}`} />;
}

export function LevelLegend() {
  return (
    <p className="tabular flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-text-muted">
      <span>Series:</span>
      {SET_LEVELS.map((from, level) => (
        <span key={from} className="flex items-center gap-1.5">
          <LevelSwatch level={level} />
          {level === 0 ? "0" : level === 1 ? "menos de 5" : `${from} o más`}
        </span>
      ))}
    </p>
  );
}

interface Props {
  level?: (muscle: Muscle) => number;
  selected?: Muscle | null;
  /** What the pointer reads over a muscle. */
  describe: (muscle: Muscle) => string;
  onPick: (muscle: Muscle) => void;
}

function Side({ side, level, selected, describe, onPick }: Props & { side: BodySide }) {
  return (
    <svg viewBox={side.viewBox} className="h-auto min-w-0 flex-1">
      {side.rest.map((path) => (
        <path key={path} d={path} className="fill-border" />
      ))}
      {side.muscles.map(([muscle, paths]) => {
        const shade = level?.(muscle) ?? 0;
        return (
          <g
            key={muscle}
            data-muscle={muscle}
            data-level={shade}
            data-selected={muscle === selected}
            onClick={() => onPick(muscle)}
            className={`cursor-pointer hover:brightness-90 ${
              muscle === selected ? "fill-brand" : SHADES[shade]
            }`}
          >
            <title>{describe(muscle)}</title>
            {paths.map((path) => (
              <path key={path} d={path} />
            ))}
          </g>
        );
      })}
    </svg>
  );
}

/**
 * The body from the front and from behind. Only for the pointer: next to it
 * there is always a list that says and does the same.
 */
export function BodyMap(props: Props) {
  return (
    <div aria-hidden="true" className="mx-auto flex w-full max-w-sm gap-4">
      <Side side={FRONT} {...props} />
      <Side side={BACK} {...props} />
    </div>
  );
}
