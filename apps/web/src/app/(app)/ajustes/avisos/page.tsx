import { pageFetch } from "@/lib/api/server";

import { SettingsTabs } from "../SettingsTabs";
import { NoticeEmailSwitch } from "./NoticeEmailSwitch";

interface Me {
  email: string;
  personal_hub_enabled: boolean;
}

async function EmailNotices({ email }: { email: string }) {
  const settings = await pageFetch<{ emails_enabled: boolean }>("/me/hub/notices/settings");
  return (
    <>
      <div className="hub-card flex flex-col gap-1 p-4">
        <NoticeEmailSwitch initial={settings.emails_enabled} />
        <p className="text-sm text-text-muted">
          Llegan a <span className="break-all font-medium text-text">{email}</span>
        </p>
      </div>
      <section className="flex flex-col gap-2 rounded-2xl bg-surface-sunken p-4 text-sm text-text-muted">
        <h3 className="font-semibold text-text">Qué se envía</h3>
        <p>
          Pagos de tarjetas y cuotas de deudas: 5 días antes, 1 día antes y si quedan en mora.
        </p>
        <p>Presupuestos: cuando superas el límite de una categoría, una vez al mes.</p>
        <p>Un correo al día como máximo, sin montos.</p>
      </section>
    </>
  );
}

export default async function NoticesPage() {
  const me = await pageFetch<Me>("/auth/me");

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-[1.75rem] font-bold">Ajustes</h1>
      <SettingsTabs />
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">Avisos</h2>
        <p className="text-sm text-text-muted">
          {me.personal_hub_enabled
            ? "Vencimientos y presupuestos tuyos. Nadie más los ve. En la app están siempre, en la campana de Personal."
            : "Los avisos son del espacio Personal, que está cerrado para tu cuenta."}
        </p>
      </div>
      {me.personal_hub_enabled ? await EmailNotices({ email: me.email }) : null}
    </div>
  );
}
