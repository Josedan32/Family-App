import { newId } from "@/lib/newId";

export type ToastType = "info" | "success" | "warning" | "danger";

export interface ToastAction {
  label: string;
  run: () => void;
}

export interface ToastInput {
  message: string;
  type?: ToastType;
  /** One thing to do about it, such as undoing. Using it closes the toast. */
  action?: ToastAction;
  /** What to go on with, shown before `action`. Using it closes the toast too. */
  before?: ToastAction;
  /** It takes the place of the one with the same key. */
  key?: string;
  /** It went without its actions being used. */
  onClose?: () => void;
}

export interface ToastEvent extends ToastInput {
  id: string;
  type: ToastType;
}

type Listener = (toast: ToastEvent) => void;

/**
 * Plain pub-sub, not a React context: plain modules (clientFetch) need to
 * raise a toast without being inside a component tree.
 */
const listeners = new Set<Listener>();

export function pushToast({ type = "info", ...toast }: ToastInput): void {
  const event: ToastEvent = { ...toast, id: newId(), type };
  for (const listener of listeners) listener(event);
}

export function subscribeToast(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const dismissers = new Set<(key: string) => void>();

/** Closes the toast with that key, as its button would. */
export function dismissToast(key: string): void {
  for (const dismiss of dismissers) dismiss(key);
}

export function subscribeDismiss(dismiss: (key: string) => void): () => void {
  dismissers.add(dismiss);
  return () => dismissers.delete(dismiss);
}
