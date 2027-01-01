"use client";

import { ApiError, toProblem, UNAVAILABLE } from "./errors";

/** Long enough for the browser to have taken the file. */
const KEPT_MS = 60_000;

/** Saves what the API answers as a file, under the name the API gives it. */
export async function downloadFile(path: string, fallbackName: string): Promise<void> {
  const response = await fetch(`/api/proxy${path}`).catch(() => {
    throw new ApiError(UNAVAILABLE);
  });
  if (!response.ok) {
    throw new ApiError(toProblem(await response.json().catch(() => null), response.status));
  }

  const named = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") ?? "");
  const address = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = address;
  link.download = named?.[1] ?? fallbackName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(address), KEPT_MS);
}
