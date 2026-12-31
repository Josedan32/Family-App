import repdb from "../../../scripts/repdb.json";

import type { ExerciseOption, Muscle } from "./exercises";

/** Where `scripts/fetch-repdb.mjs` leaves them. A new version is a new address. */
const ROOT = `/repdb/${repdb.commit.slice(0, 12)}`;

/** RepDB's picture of each muscle. There is none of the neck. */
const MUSCLE_PICTURE: Record<Muscle, string | null> = {
  abdominals: "rectus-abdominis",
  abductors: "abductors",
  adductors: "adductors",
  biceps: "biceps-brachii",
  calves: "gastrocnemius",
  chest: "pectoralis-major",
  forearms: "forearm-flexors",
  glutes: "gluteus-maximus",
  hamstrings: "hamstrings",
  lats: "latissimus-dorsi",
  lower_back: "erector-spinae",
  middle_back: "rhomboids",
  neck: null,
  quadriceps: "quadriceps",
  shoulders: "lateral-deltoid",
  traps: "trapezius",
  triceps: "triceps-brachii",
};

/** What can stand for an exercise in a small space, best first. */
export function thumbnails({ drawing, muscles }: ExerciseOption): string[] {
  const muscle = MUSCLE_PICTURE[muscles[0]];
  return [
    ...(drawing ? [`${ROOT}/thumb/${drawing}.webp`] : []),
    ...(muscle ? [`${ROOT}/muscle/${muscle}.webp`] : []),
  ];
}

export function poses({ drawing, poses: count, name }: ExerciseOption) {
  if (!drawing) return [];
  const full = `${ROOT}/full/${drawing}`;
  return count === 2
    ? [
        { label: "Inicio", alt: `Inicio de ${name}`, src: `${full}-start.webp` },
        { label: "Final", alt: `Final de ${name}`, src: `${full}-peak.webp` },
      ]
    : [{ label: null, alt: name, src: `${full}-main.webp` }];
}
