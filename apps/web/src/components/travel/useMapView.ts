import { useCallback, useEffect, useRef, useState } from "react";

import { REGIONS, type Continent } from "@/lib/travel/map";

export const VIEW_WIDTH = 1000;
/** Taller than the map, so there is sea above Greenland and below Chile. */
export const VIEW_HEIGHT = 540;
const CLOSEST = 30;
const STEP = 1.8;
/** Pixels a finger may move and still be a tap. */
const TAP_SLOP = 8;

interface View {
  k: number;
  x: number;
  y: number;
}
const WORLD: View = { k: 1, x: 0, y: 0 };
export type Region = Continent | "Mundo";

const between = (low: number, value: number, high: number) => Math.min(Math.max(value, low), high);

/**
 * Zoom and pan. The view lives outside React: a finger moves it on every frame,
 * and only the transform of one group changes.
 */
export function useMapView(top: number) {
  const svg = useRef<SVGSVGElement>(null);
  const group = useRef<SVGGElement>(null);
  /** The lines and dots over the countries: another drawing, which moves with them. */
  const overlay = useRef<SVGGElement>(null);
  /** Read once per gesture: measuring on each frame makes the browser lay out again. */
  const box = useRef({ left: 0, top: 0, width: VIEW_WIDTH });
  const view = useRef(WORLD);
  const frame = useRef(0);
  /** The last gesture dragged the map, so its click is not a tap. */
  const dragged = useRef(false);
  const [zoomed, setZoomed] = useState(false);
  const [region, setRegion] = useState<Region | null>("Mundo");

  const measure = useCallback(() => {
    const { left, top, width } = svg.current!.getBoundingClientRect();
    box.current = { left, top, width: width || VIEW_WIDTH };
  }, []);

  const paint = useCallback(() => {
    frame.current = 0;
    const { k, x, y } = view.current;
    for (const layer of [group.current, overlay.current]) {
      if (layer) layer.style.transform = `translate(${x}px, ${y}px) scale(${k})`;
    }
    // How much of the map one pixel is, for the lines of the journey. Not on the
    // countries: they would all be styled again on every frame.
    overlay.current?.style.setProperty("--travel-px", String(VIEW_WIDTH / box.current.width / k));
  }, []);

  const move = useCallback(
    ({ k, x, y }: View, glide: boolean) => {
      const near = between(1, k, CLOSEST);
      view.current = {
        k: near,
        x: between(VIEW_WIDTH * (1 - near), x, 0),
        y: between((top + VIEW_HEIGHT) * (1 - near), y, top * (1 - near)),
      };
      for (const layer of [group.current, overlay.current]) {
        layer?.toggleAttribute("data-gliding", glide);
      }
      setZoomed(near > 1);
      frame.current ||= requestAnimationFrame(paint);
    },
    [paint, top],
  );

  /** Closer or further, with this point of the screen's view staying in place. */
  const zoomAt = useCallback(
    (factor: number, px: number, py: number, glide: boolean) => {
      const { k, x, y } = view.current;
      const next = between(1, k * factor, CLOSEST);
      move({ k: next, x: px - ((px - x) * next) / k, y: py - ((py - y) * next) / k }, glide);
    },
    [move],
  );

  const show = useCallback(
    (to: Region) => {
      setRegion(to);
      if (to === "Mundo") return move(WORLD, true);
      const [left, above, right, below] = REGIONS[to];
      const k = Math.min(VIEW_WIDTH / (right - left), VIEW_HEIGHT / (below - above));
      move(
        {
          k,
          x: VIEW_WIDTH / 2 - ((left + right) / 2) * k,
          y: top + VIEW_HEIGHT / 2 - ((above + below) / 2) * k,
        },
        true,
      );
    },
    [move, top],
  );

  const step = (closer: boolean) => {
    setRegion(null);
    zoomAt(closer ? STEP : 1 / STEP, VIEW_WIDTH / 2, top + VIEW_HEIGHT / 2, true);
  };

  useEffect(() => {
    const element = svg.current;
    if (!element) return;
    const fingers = new Map<number, { x: number; y: number }>();
    let start = { x: 0, y: 0 };

    const toView = (clientX: number, clientY: number) => {
      const { left, top: above, width } = box.current;
      const unit = VIEW_WIDTH / width;
      return { x: (clientX - left) * unit, y: (clientY - above) * unit + top, unit };
    };
    const spread = () => {
      const [a, b] = [...fingers.values()];
      return { far: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    };

    const onDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      if (!fingers.size) {
        measure();
        dragged.current = false;
        start = { x: event.clientX, y: event.clientY };
      }
      fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    };
    const onMove = (event: PointerEvent) => {
      const last = fingers.get(event.pointerId);
      if (!last) return;
      const now = { x: event.clientX, y: event.clientY };
      if (fingers.size === 2) {
        const before = spread();
        fingers.set(event.pointerId, now);
        const after = spread();
        dragged.current = true;
        setRegion(null);
        const { unit } = toView(0, 0);
        const { k, x, y } = view.current;
        view.current = {
          k, x: x + (after.x - before.x) * unit, y: y + (after.y - before.y) * unit,
        };
        const middle = toView(after.x, after.y);
        zoomAt(after.far / (before.far || 1), middle.x, middle.y, false);
        return;
      }
      if (!dragged.current) {
        // Without zoom there is nowhere to go, and the finger scrolls the page.
        if (view.current.k === 1) return;
        if (Math.hypot(now.x - start.x, now.y - start.y) < TAP_SLOP) return;
        dragged.current = true;
        element.setPointerCapture(event.pointerId);
      }
      fingers.set(event.pointerId, now);
      setRegion(null);
      const { unit } = toView(0, 0);
      const { k, x, y } = view.current;
      move({ k, x: x + (now.x - last.x) * unit, y: y + (now.y - last.y) * unit }, false);
    };
    const onUp = (event: PointerEvent) => void fingers.delete(event.pointerId);
    // Two fingers are for the map, also where one scrolls the page. A drag is
    // too: left to Chrome it ends in a fling, which swallows the next tap.
    const onTouch = (event: TouchEvent) => {
      const ours = event.touches.length > 1 || (event.type === "touchmove" && view.current.k > 1);
      if (ours && event.cancelable) event.preventDefault();
    };
    // Pinching on a trackpad. The plain wheel scrolls the page.
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      setRegion(null);
      // A page that is being zoomed is not being scrolled: once per frame is plenty.
      if (!frame.current) measure();
      const at = toView(event.clientX, event.clientY);
      zoomAt(Math.exp(-event.deltaY / 100), at.x, at.y, false);
    };

    const onResize = () => {
      measure();
      paint();
    };
    element.addEventListener("pointerdown", onDown);
    element.addEventListener("pointermove", onMove);
    element.addEventListener("touchstart", onTouch, { passive: false });
    element.addEventListener("touchmove", onTouch, { passive: false });
    element.addEventListener("wheel", onWheel, { passive: false });
    // On the window: a mouse can be let go outside the map.
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("resize", onResize);
    onResize();
    return () => {
      element.removeEventListener("pointerdown", onDown);
      element.removeEventListener("pointermove", onMove);
      element.removeEventListener("touchstart", onTouch);
      element.removeEventListener("touchmove", onTouch);
      element.removeEventListener("wheel", onWheel);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("resize", onResize);
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
  }, [measure, move, paint, top, zoomAt]);

  /** The point of the map under the pointer, and how many units a pixel is. */
  const locate = (clientX: number, clientY: number) => {
    measure();
    const { left, top: above, width } = box.current;
    const unit = VIEW_WIDTH / width;
    const { k, x, y } = view.current;
    return {
      x: ((clientX - left) * unit - x) / k,
      y: ((clientY - above) * unit + top - y) / k,
      px: unit / k,
    };
  };

  return { svg, group, overlay, zoomed, region, show, step, locate, wasDragged: () => dragged.current };
}
