import { ComingSoon } from "@/components/hub/ComingSoon";
import { IconMap } from "@/components/ui/Icons";

export default function ViajesPage() {
  return (
    <ComingSoon
      title="Viajes"
      icon={<IconMap />}
      description="Aquí guardarás los países y ciudades que has visitado."
    />
  );
}
