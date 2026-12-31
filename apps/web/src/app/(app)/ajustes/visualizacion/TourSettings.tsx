"use client";

import { Button } from "@/components/ui/Button";
import { labelOf } from "@/lib/tour/labels";
import { resumeTour, startTour, useTour } from "@/lib/tour/progress";
import { useModules } from "@/lib/useModules";

/** The tour again, whole or of one module: only of what this member sees. */
export function TourSettings({ userId, hasPersonal }: { userId: string; hasPersonal: boolean }) {
  const tour = useTour(userId);
  const personal = useModules("personal");
  const family = useModules("family");
  const modules = [...(hasPersonal ? personal : []), ...family];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        {tour && !tour.running ? (
          <Button onClick={resumeTour} className="min-h-[44px] !py-2 text-sm">
            Seguir en {labelOf(tour.modules[tour.at])}
          </Button>
        ) : null}
        <Button
          variant="secondary"
          onClick={() => startTour(userId, modules.map(({ id }) => id))}
          className="min-h-[44px] !py-2 text-sm"
        >
          Ver todo
        </Button>
      </div>
      <ul aria-label="Recorrido de un módulo" className="flex flex-wrap gap-2">
        {modules.map(({ id, label, Icon }) => (
          <li key={id}>
            <button
              type="button"
              onClick={() => startTour(userId, [id])}
              className="flex min-h-[44px] items-center gap-2 rounded-full bg-surface-sunken px-4 text-sm font-medium active:opacity-80"
            >
              <Icon aria-hidden="true" className="flex-none text-lg text-text-muted" />
              {label}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
