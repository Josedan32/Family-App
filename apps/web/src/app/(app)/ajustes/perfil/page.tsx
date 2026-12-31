import { pageFetch } from "@/lib/api/server";

import { CategoriesRow } from "./CategoriesRow";
import { ProfileForm } from "./ProfileForm";
import { SettingsTabs } from "../SettingsTabs";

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
    <div className="flex flex-col gap-4">
      <h1 className="text-[1.75rem] font-bold">Ajustes</h1>
      <SettingsTabs />
      <CategoriesRow />
      <h2 className="text-lg font-semibold">Perfil</h2>
      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium text-text-muted">Correo de la cuenta</span>
        <span className="break-all">{me.email}</span>
        <span className="text-xs text-text-muted">
          Comprueba que sea real: ahí llega el enlace si olvidas tu contraseña.
        </span>
      </div>
      <ProfileForm initial={me} />
    </div>
  );
}
