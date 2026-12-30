import { LinkTabs } from "@/components/ui/LinkTabs";

const TABS = [
  { href: "/ajustes/perfil", label: "Perfil" },
  { href: "/ajustes/privacidad", label: "Privacidad" },
  { href: "/ajustes/avisos", label: "Avisos" },
  { href: "/ajustes/visualizacion", label: "Visualización" },
] as const;

export function SettingsTabs() {
  return <LinkTabs tabs={TABS} />;
}
