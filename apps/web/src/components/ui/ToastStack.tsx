"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { Toast } from "@/components/ui/Toast";
import { subscribeDismiss, subscribeToast, type ToastEvent } from "@/lib/toast";

const AUTO_DISMISS_MS = 6000;

/** Equal notices share an id, so several failures at once show as one. Those
 * with an action never do: each undoes its own thing. */
function idOf(toast: ToastEvent): string {
  if (toast.key) return toast.key;
  return toast.action ? toast.id : `${toast.type}:${toast.message}`;
}

export function ToastStack() {
  const [toasts, setToasts] = useState<ToastEvent[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const closers = useRef(new Map<string, () => void>());

  const leave = useCallback((id: string) => {
    closers.current.delete(id);
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setToasts((current) => current.filter((t) => t.id !== id));
  }, []);

  const close = useCallback((id: string) => {
    const onClose = closers.current.get(id);
    leave(id);
    onClose?.();
  }, [leave]);

  useEffect(() => subscribeDismiss(close), [close]);
  useEffect(() => {
    return subscribeToast((event) => {
      const toast = { ...event, id: idOf(event) };
      if (toast.key) close(toast.id);
      if (toast.onClose) closers.current.set(toast.id, toast.onClose);
      setToasts((current) =>
        current.some((t) => t.id === toast.id) ? current : [...current, toast],
      );
      clearTimeout(timers.current.get(toast.id));
      timers.current.set(toast.id, setTimeout(() => close(toast.id), AUTO_DISMISS_MS));
    });
  }, [close]);

  if (toasts.length === 0) return null;

  return (
    <div className="safe-top pointer-events-none fixed inset-x-0 top-0 z-50 flex flex-col items-center gap-2 p-4 sm:inset-x-auto sm:right-4 sm:items-end">
      {toasts.map((toast) => (
        <div key={toast.id} className="pointer-events-auto w-full sm:w-auto">
          <Toast
            message={toast.message}
            type={toast.type}
            action={toast.action}
            before={toast.before}
            onUse={() => leave(toast.id)}
            onClose={() => close(toast.id)}
          />
        </div>
      ))}
    </div>
  );
}
