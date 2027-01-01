import { pageFetch } from "@/lib/api/server";
import { Providers } from "@/lib/query";

import { DeleteAccount, type DeletionPreview } from "./DeleteAccount";

/** Outside the app's frame: someone without a household reaches it too. */
export default async function DeleteAccountPage() {
  const preview = await pageFetch<DeletionPreview>("/me/account/deletion");
  return (
    <Providers>
      <main className="mx-auto flex min-h-[100dvh] max-w-sm flex-col justify-center px-6 pb-[calc(2.5rem+env(safe-area-inset-bottom))] pt-[calc(2.5rem+env(safe-area-inset-top))]">
        <DeleteAccount preview={preview} />
      </main>
    </Providers>
  );
}
