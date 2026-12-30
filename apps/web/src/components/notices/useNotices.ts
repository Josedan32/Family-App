import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { clientFetch } from "@/lib/api/client";
import type { components } from "@/lib/api/generated/schema";
import { NOTICES_KEY } from "@/lib/query";
import { useUrlPanel } from "@/lib/urlPanel";

export type Notice = components["schemas"]["NoticeResponse"];
type Notices = components["schemas"]["NoticesResponse"];

/** Opened from the header, shown by the shell. */
export function useNoticesPanel() {
  return useUrlPanel("avisos", "1");
}

export function useNotices() {
  return useQuery({
    queryKey: NOTICES_KEY,
    // Nobody asked for it, so a failure is told in the sheet and not in a toast.
    queryFn: () => clientFetch<Notices>("/me/hub/notices", undefined, { quiet: true }),
    select: (data) => data.notices,
  });
}

export function useDismissNotice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (key: string) =>
      clientFetch("/me/hub/notices/dismiss", { method: "POST", body: JSON.stringify({ key }) }),
    onMutate: async (key) => {
      await queryClient.cancelQueries({ queryKey: NOTICES_KEY });
      const before = queryClient.getQueryData<Notices>(NOTICES_KEY);
      queryClient.setQueryData<Notices>(
        NOTICES_KEY,
        (data) => data && { notices: data.notices.filter((notice) => notice.key !== key) },
      );
      return before;
    },
    // Put back before asking again: without a connection the list would stay
    // empty and claim there is nothing due. A success is read again by itself.
    onError: (_error, _key, before) => {
      queryClient.setQueryData(NOTICES_KEY, before);
      void queryClient.invalidateQueries({ queryKey: NOTICES_KEY });
    },
  });
}
