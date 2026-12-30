import { forwardPassword } from "@/lib/api/forwardPassword";
import { clearSession } from "@/lib/session";

// A free host takes about a minute to wake the API up.
export const maxDuration = 120;

export async function POST(request: Request) {
  const response = await forwardPassword("/auth/reset-password", request);
  // The API has just closed every session, this browser's included.
  if (response.status === 204) await clearSession();
  return response;
}
