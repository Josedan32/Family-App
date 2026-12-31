import {
  VisibilitySettingsForm,
  type VisibilitySettings,
} from "@/components/privacy/VisibilitySettingsForm";
import { pageFetch } from "@/lib/api/server";

import { SettingsPage } from "../SettingsPage";

export default async function PrivacyPage() {
  const settings = await pageFetch<VisibilitySettings>("/me/visibility");
  return (
    <SettingsPage>
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">Privacidad</h2>
        <p className="text-sm text-text-muted">Decide qué ve tu familia sobre tus finanzas.</p>
      </div>
      <VisibilitySettingsForm initial={settings} />
    </SettingsPage>
  );
}
