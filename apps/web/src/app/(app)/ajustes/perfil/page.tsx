import Link from "next/link";

import { DataExportRow } from "@/components/account/DataExportRow";
import { pageFetch } from "@/lib/api/server";

import { CategoriesRow } from "./CategoriesRow";
import { ProfileForm } from "./ProfileForm";
import { SettingsPage } from "../SettingsPage";

interface Me {
  id: string;
  email: string;
  display_name: string;
  photo_url: string | null;
  birth_date: string | null;
  age: number | null;
}

export default async function ProfilePage() {
  const me = await pageFetch<Me>("/auth/me");

  return (
    <SettingsPage>
      <CategoriesRow />
      <DataExportRow />
      <ProfileForm initial={me}>
        <div className="flex flex-col gap-1">
          <span className="text-sm font-medium text-text-muted">Correo de la cuenta</span>
          <span className="break-all">{me.email}</span>
          <span className="text-xs text-text-muted">
            Comprueba que sea real: ahí llega el enlace si olvidas tu contraseña.
          </span>
        </div>
      </ProfileForm>
      <Link
        href="/cuenta/eliminar"
        className="flex min-h-11 items-center justify-center font-semibold text-danger lg:self-start"
      >
        Eliminar mi cuenta
      </Link>
    </SettingsPage>
  );
}
