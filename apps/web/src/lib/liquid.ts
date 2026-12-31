const POINTS = 96;
const STEPS = 16;
const LOBES = 5;
const WOBBLE = 0.18;

/**
 * Keyframes for a drop that grows from (x, y) until it covers `reach` pixels,
 * its edge rippling on the way and settling into a circle. Every frame has the
 * same number of points, which is what lets `clip-path` interpolate them.
 */
export function liquidFrames(x: number, y: number, reach: number): string[] {
  return Array.from({ length: STEPS + 1 }, (_, step) => {
    const time = step / STEPS;
    // Slightly past the reach: the flat sides of the polygon cut inside it.
    const radius = reach * 1.01 * (1 - (1 - time) ** 3);
    const wobble = WOBBLE * (1 - time);
    const points = Array.from({ length: POINTS }, (_, point) => {
      const angle = (2 * Math.PI * point) / POINTS;
      const r = radius * (1 + wobble * Math.sin(LOBES * angle + time * 3 * Math.PI));
      return `${(x + r * Math.cos(angle)).toFixed(1)}px ${(y + r * Math.sin(angle)).toFixed(1)}px`;
    });
    return `polygon(${points.join(", ")})`;
  });
}

const STAIN_POINTS = 240;
const STAIN_STEPS = 60;
/** Half the width, in radians, of the tongue that runs ahead to each corner. */
const TONGUE_WIDTH = 0.28;

/** Fast away from the finger, settling at the edges. */
const rush = (t: number) => 1 - (1 - t) ** 2.2;

/** How far apart two directions are, the short way round. */
const turn = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/**
 * A stain that spreads from (x, y) over a `width` by `height` screen: lumpy,
 * never the same speed in two directions, with a tongue that gets to each
 * corner before the rest does.
 */
export function stainFrames(x: number, y: number, width: number, height: number): string[] {
  const corners = [
    [0, 0],
    [width, 0],
    [width, height],
    [0, height],
  ].map(([cx, cy]) => ({ angle: Math.atan2(cy - y, cx - x), far: Math.hypot(cx - x, cy - y) }));
  const reach = Math.max(...corners.map((corner) => corner.far)) * 1.02;
  // Kept between frames: a stain that pulled back would look like a flinch.
  const radii = new Array<number>(STAIN_POINTS).fill(0);

  return Array.from({ length: STAIN_STEPS + 1 }, (_, step) => {
    const time = step / STAIN_STEPS;
    const body = reach * rush(time);
    const lumpiness = 1 - time ** 3;
    const points = radii.map((previous, point) => {
      const angle = (2 * Math.PI * point) / STAIN_POINTS;
      const lumps =
        0.2 * Math.sin(3 * angle + 1.3 + time * 2) +
        0.12 * Math.sin(5 * angle + 4 - time * 3) +
        0.06 * Math.sin(11 * angle + time * 6);
      let r = body * (0.82 + lumpiness * lumps);
      for (const corner of corners) {
        const ahead = corner.far * rush(Math.min(1, time * 1.2)) - r;
        if (ahead > 0) r += ahead * Math.exp(-((turn(angle, corner.angle) / TONGUE_WIDTH) ** 2));
      }
      // Whatever it was doing, it ends as a circle past the last corner.
      radii[point] = step === STAIN_STEPS ? reach : Math.min(reach, Math.max(previous, r));
      const px = x + radii[point] * Math.cos(angle);
      const py = y + radii[point] * Math.sin(angle);
      return `${px.toFixed(1)}px ${py.toFixed(1)}px`;
    });
    return `polygon(${points.join(", ")})`;
  });
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}
