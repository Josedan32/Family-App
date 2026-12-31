import { pageFetch } from "@/lib/api/server";

import { NoticeEmailSwitch } from "../avisos/NoticeEmailSwitch";
import { SettingsPage } from "../SettingsPage";
import { ThemeSettings } from "./ThemeSettings";
import { TourSettings } from "./TourSettings";
import { ViewModeSettings } from "./ViewModeSettings";

interface Me {
  id: string;
  email: string;
  personal_hub_enabled: boolean;
}

/** One setting: what it is on the left, its control on the right. */
function Row({ title, hint, children }: { title: string; hint: React.ReactNode; children?: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between md:gap-6">
      <div className="flex min-w-0 flex-col gap-1">
        <h2 className="text-base font-semibold">{title}</h2>
        <p className="text-sm text-text-muted">{hint}</p>
      </div>
      {children ? <div className="min-w-0 md:max-w-[50%] md:flex-none">{children}</div> : null}
    </section>
  );
}

export default async function PreferencesPage() {
  const me = await pageFetch<Me>("/auth/me");
  const emails = me.personal_hub_enabled
    ? await pageFetch<{ emails_enabled: boolean }>("/me/hub/notices/settings")
    : null;

  return (
    <SettingsPage>
      <div className="hub-card flex flex-col divide-y divide-border">
        <Row title="Apariencia" hint="Se guarda en este dispositivo.">
          <ThemeSettings />
        </Row>
        <Row
          title="Listas"
          hint="Cómo ver ingresos, gastos, ahorros, deudas, gastos del hogar y tareas. Se guarda en este dispositivo."
        >
          <ViewModeSettings />
        </Row>
        <Row
          title="Avisos"
          hint={
            emails ? (
              <>
                Vencimientos y presupuestos tuyos. Nadie más los ve. En la app están siempre, en la
                campana de Personal. Los correos llegan a{" "}
                <span className="break-all font-medium text-text">{me.email}</span>
              </>
            ) : (
              "Los avisos son del espacio Personal, que está cerrado para tu cuenta."
            )
          }
        >
          {emails ? <NoticeEmailSwitch initial={emails.emails_enabled} /> : null}
        </Row>
        <Row title="Recorrido" hint="Repite la explicación de toda la app o de un solo módulo.">
          <TourSettings userId={me.id} hasPersonal={me.personal_hub_enabled} />
        </Row>
        <Row
          title="Créditos"
          hint={
            <>
              Dibujos, instrucciones y consejos de los ejercicios de Gym:{" "}
              <a
                href="https://repdb.co"
                target="_blank"
                rel="noreferrer"
                className="font-medium text-brand underline underline-offset-2"
              >
                Exercise data by RepDB (repdb.co)
              </a>
            </>
          }
        />
      </div>
      {emails ? (
        <section className="flex flex-col gap-1 rounded-2xl bg-surface-sunken p-4 text-sm text-text-muted">
          <h3 className="font-semibold text-text">Qué se envía</h3>
          <p>Pagos de tarjetas y cuotas de deudas: 5 días antes, 1 día antes y si quedan en mora.</p>
          <p>Presupuestos: cuando superas el límite de una categoría, una vez al mes.</p>
          <p>Un correo al día como máximo, sin montos.</p>
        </section>
      ) : null}
    </SettingsPage>
  );
}
