"use client";

import { pushToast } from "@/lib/toast";

import { ApiError, toProblem } from "./errors";

/** Browser fetch. Goes through the proxy route so the token stays httpOnly. */
export async function clientFetch<T>(
  path: string,
  init?: RequestInit,
  options?: {
    quietOn?: string[];
    /** No toast at all: for what loads without anyone asking. */
    quiet?: boolean;
  },
): Promise<T> {
  const response = await fetch(`/api/proxy${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });

  if (response.status === 204) return undefined as T;

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const problem = toProblem(body, response.status);
    // A toast fires for every failed request so a failure is never silent,
    // unless the caller renders its own explanation for that problem type.
    if (!options?.quiet && !options?.quietOn?.includes(problem.type)) {
      pushToast({ message: problem.title, type: "danger" });
    }
    throw new ApiError(problem);
  }
  return body as T;
}
