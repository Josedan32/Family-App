import { isPaymentMethod, type PaymentMethod } from "@/components/finance/TransactionForm";

const KEY = "fh-last-method";

/** Per device: silently recording "Efectivo" for someone who never pays in cash is wrong data. */
export function readLastMethod(): PaymentMethod {
  try {
    const stored = localStorage.getItem(KEY);
    return isPaymentMethod(stored) ? stored : "cash";
  } catch {
    return "cash";
  }
}

export function saveLastMethod(method: PaymentMethod): void {
  try {
    localStorage.setItem(KEY, method);
  } catch {
    // Private browsing can refuse the write; the default just won't stick.
  }
}
