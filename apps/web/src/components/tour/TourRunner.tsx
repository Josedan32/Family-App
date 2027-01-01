"use client";

import dynamic from "next/dynamic";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";

import { useModuleOff } from "@/components/layout/ModulesProvider";
import { MODULES } from "@/lib/modules";
import { locate } from "@/lib/navigation";
import { arrive, leaveTour, moveOf, nextModule, travelFrom, useTour } from "@/lib/tour/progress";

const TourStage = dynamic(() => import("./TourStage"), { ssr: false });

/**
 * Takes the member from module to module. Both spaces mount one, and the tour
 * lives outside React, so it goes on when the space changes.
 */
export function TourRunner({ userId }: { userId: string }) {
  const tour = useTour(userId);
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const { tab } = locate(pathname, search.get("tab"));
  const address = `${pathname}?${search}`;
  const target = tour?.modules[tour.at] ?? null;
  const off = useModuleOff()(target) !== undefined;
  const move = !tour?.running ? null : off ? "skip" : moveOf(tour, tab, address);

  useEffect(() => {
    if (move === "go") {
      travelFrom(address);
      router.push(MODULES.find(({ id }) => id === target)!.href);
    } else if (move === "show") arrive();
    else if (move === "leave") leaveTour();
    else if (move === "skip") nextModule();
  }, [move, target, address, router]);

  return tour && move === "show" ? <TourStage tour={tour} /> : null;
}
