"use client";

import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";

export const NOTICES_KEY = ["notices"] as const;

function createClient(): QueryClient {
  const client: QueryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: 0 } },
    // Here and not in each form: a payment, a purchase, a limit or a deleted
    // movement can all change the notices, and the next one would forget to.
    mutationCache: new MutationCache({
      onSuccess: () => void client.invalidateQueries({ queryKey: NOTICES_KEY }),
    }),
  });
  return client;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(createClient);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
