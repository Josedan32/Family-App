import { forwardPassword } from "@/lib/api/forwardPassword";

// A free host takes about a minute to wake the API up.
export const maxDuration = 120;

export async function POST(request: Request) {
  return forwardPassword("/auth/forgot-password", request);
}
