import { clientFetch } from "@/lib/api/client";

/**
 * Where a person is with the welcome: it opens by itself for a new account, is
 * offered once to whoever was here before it existed, and then never again.
 */
export type Welcome = "pending" | "offered" | "done";

export const WELCOME_HREF = "/bienvenida";

export const closeWelcome = () =>
  clientFetch<void>("/me/welcome", { method: "PUT", body: JSON.stringify({ state: "done" }) });
