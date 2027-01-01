"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useId, useState } from "react";

import { labelsOf } from "@/lib/tour/labels";
import { dismissTour, resumeTour, useTour } from "@/lib/tour/progress";
import { closeWelcome, WELCOME_HREF, type Welcome } from "@/lib/tour/welcome";
import { useLocate } from "@/lib/useLocate";
import { useModules } from "@/lib/useModules";

const primary =
  "hub-press flex min-h-[44px] items-center justify-center rounded-xl bg-brand px-4 text-sm font-semibold text-brand-contrast active:opacity-80";
const quiet =
  "hub-press min-h-[44px] rounded-xl px-4 text-sm font-semibold text-text-muted active:bg-surface-sunken";

function Offer({ title, text, children }: { title: string; text: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="hub-card mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 p-4"
    >
      <div className="min-w-0 flex-auto basis-64">
        <h2 id={id} className="text-base font-semibold">{title}</h2>
        <p className="text-sm text-text-muted">{text}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </section>
  );
}

/**
 * A card at the head of the first page of each space, never over it: to meet
 * the app, for whoever was here before the tour, or to go on with one left halfway.
 */
export function TourOffer({ userId, welcome }: { userId: string; welcome?: Welcome }) {
  const router = useRouter();
  const { tab } = useLocate();
  const pathname = usePathname();
  const first = useModules("personal").at(0);
  const tour = useTour(userId);
  const [answered, setAnswered] = useState(false);

  const isFirst = tab === "home" || (tab === first?.id && pathname === first.href.split("?")[0]);
  if (!isFirst || tour?.running) return null;

  if (tour && !tour.dismissed) {
    return (
      <Offer
        title="Sigue tu recorrido"
        text={`Te falta conocer ${labelsOf(tour.modules.slice(tour.at))}.`}
      >
        <button type="button" onClick={resumeTour} className={primary}>Seguir</button>
        <button type="button" onClick={dismissTour} className={quiet}>Ahora no</button>
      </Offer>
    );
  }

  if (welcome !== "offered" || answered) return null;

  async function refuse() {
    setAnswered(true);
    try {
      await closeWelcome();
      // The answer comes with the page: without this, going back would ask again.
      router.refresh();
    } catch {
      // clientFetch said so. It is asked again another day.
    }
  }

  return (
    <Offer title="Conoce Orbit" text="Un recorrido corto por los módulos que te interesen. Nada cambia si no quieres.">
      <Link href={WELCOME_HREF} className={primary}>Ver el recorrido</Link>
      <button type="button" onClick={() => void refuse()} className={quiet}>No, gracias</button>
    </Offer>
  );
}
