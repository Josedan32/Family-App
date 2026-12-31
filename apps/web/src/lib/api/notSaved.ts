import { ApiError } from "@/lib/api/errors";
import { pushToast } from "@/lib/toast";

/** Without a connection a change fails at once, instead of waiting for one. */
export const AT_ONCE = { networkMode: "always" } as const;

/** Why something was not saved, for the form that still holds it. */
export function whyNotSaved(error: Error): string {
  return error instanceof ApiError
    ? error.message
    : "No se guardó. Revisa tu conexión e inténtalo de nuevo.";
}

/** For a change with no form of its own. The rest, clientFetch already told. */
export function tellNotSaved(error: Error): void {
  if (!(error instanceof ApiError)) pushToast({ message: whyNotSaved(error), type: "danger" });
}
