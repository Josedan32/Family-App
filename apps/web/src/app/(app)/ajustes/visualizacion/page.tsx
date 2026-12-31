import { SettingsTabs } from "../SettingsTabs";
import { ThemeSettings } from "./ThemeSettings";
import { ViewModeSettings } from "./ViewModeSettings";

export default function VisualizationPage() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-[1.75rem] font-bold">Ajustes</h1>
      <SettingsTabs />
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">Visualización</h2>
        <p className="text-sm text-text-muted">
          Cómo ver tus ingresos, gastos, ahorros, deudas, los gastos del hogar y las tareas. Se guarda en este
          dispositivo.
        </p>
      </div>
      <ViewModeSettings />
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">Apariencia</h2>
        <p className="text-sm text-text-muted">Se guarda en este dispositivo.</p>
      </div>
      <ThemeSettings />
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">Créditos</h2>
        <p className="text-sm text-text-muted">
          Dibujos, instrucciones y consejos de los ejercicios de Gym:{" "}
          <a
            href="https://repdb.co"
            target="_blank"
            rel="noreferrer"
            className="font-medium text-brand underline underline-offset-2"
          >
            Exercise data by RepDB (repdb.co)
          </a>
        </p>
      </div>
    </div>
  );
}
