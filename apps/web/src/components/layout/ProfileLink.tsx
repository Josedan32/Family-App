import Link from "next/link";

import { Avatar } from "@/components/ui/Avatar";

import type { CurrentUser } from "./types";

/** The way into settings from the top right of a page. */
export function ProfileLink({ user }: { user: CurrentUser }) {
  return (
    <Link
      href="/ajustes/perfil"
      aria-label="Tu perfil"
      className="hub-press flex h-11 w-11 flex-none items-center justify-center rounded-full"
    >
      <Avatar displayName={user.display_name} photoUrl={user.photo_url} seed={user.id} size="sm" />
    </Link>
  );
}
