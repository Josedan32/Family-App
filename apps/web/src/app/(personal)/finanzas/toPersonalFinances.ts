import { redirect } from "next/navigation";

import { isMonth } from "@/lib/months";

export interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** Sends a retired screen to the one that replaced it, on the same month. */
export async function toPersonalFinances({ searchParams }: PageProps): Promise<never> {
  const { mes } = await searchParams;
  const month = typeof mes === "string" && isMonth(mes) ? `?mes=${mes}` : "";
  redirect(`/personal/finanzas${month}`);
}
