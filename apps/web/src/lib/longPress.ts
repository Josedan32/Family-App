import { useEffect, useRef } from "react";

/** Before the half second at which phones open their own menu. */
const HOLD_MS = 450;
/** A resting finger trembles; one that scrolls goes further than this. */
const SLACK_PX = 10;
/** How long after the finger lifts a browser may still send its click. */
const LATE_CLICK_MS = 400;

/** The click of the finger that was holding would press whatever is now under it. */
function ignoreItsClick() {
  const onClick = (event: MouseEvent) => {
    // The keyboard's has no presses to count, and is meant.
    if (event.detail === 0) return;
    event.preventDefault();
    event.stopPropagation();
    stop();
  };
  const onLift = () => setTimeout(stop, LATE_CLICK_MS);
  function stop() {
    window.removeEventListener("click", onClick, true);
    window.removeEventListener("pointerdown", stop, true);
    window.removeEventListener("pointerup", onLift, true);
    window.removeEventListener("pointercancel", onLift, true);
  }
  window.addEventListener("click", onClick, true);
  window.addEventListener("pointerdown", stop, true);
  window.addEventListener("pointerup", onLift, true);
  window.addEventListener("pointercancel", onLift, true);
}

/**
 * Something else when it is held instead of touched. The element also needs the
 * `hub-hold` class, which keeps Safari's menu and text selection away.
 */
export function useLongPress(onHold: () => void) {
  const held = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const touch = useRef(false);
  const cancel = () => {
    if (held.current) clearTimeout(held.current.timer);
    held.current = null;
  };
  useEffect(() => cancel, []);

  return {
    onPointerDown(event: React.PointerEvent) {
      // A second finger is a gesture, not a press.
      cancel();
      touch.current = event.pointerType !== "mouse";
      if (!event.isPrimary || event.button !== 0) return;
      const timer = setTimeout(() => {
        held.current = null;
        ignoreItsClick();
        onHold();
      }, HOLD_MS);
      held.current = { timer, x: event.clientX, y: event.clientY };
    },
    onPointerMove({ clientX, clientY }: React.PointerEvent) {
      const from = held.current;
      if (from && Math.hypot(clientX - from.x, clientY - from.y) > SLACK_PX) cancel();
    },
    onPointerUp: cancel,
    // The browser took the finger to scroll.
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    onContextMenu(event: React.MouseEvent) {
      if (touch.current) event.preventDefault();
    },
  };
}
