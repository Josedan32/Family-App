import { ComingSoon } from "@/components/hub/ComingSoon";
import { IconDumbbell } from "@/components/ui/Icons";

export default function GymPage() {
  return (
    <ComingSoon
      title="Gym"
      icon={<IconDumbbell />}
      description="Aquí registrarás tus rutinas, series y pesos, y verás tu progreso."
    />
  );
}
