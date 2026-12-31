"use client";

import "driver.js/dist/driver.css";
import "./tour.css";

import { driver, type DriveStep, type PopoverDOM } from "driver.js";
import { useEffect } from "react";

import { prefersReducedMotion } from "@/lib/liquid";
import { MODULES, type ModuleId } from "@/lib/modules";
import { TOUR } from "@/lib/tour/content";
import { leaveTour, nextModule, previousModule, type Tour } from "@/lib/tour/progress";
import { pushToast } from "@/lib/toast";

import { findAnchor, findTitle, pageSettled } from "./onScreen";

const labelOf = (id: ModuleId) => MODULES.find((module) => module.id === id)!.label;

/** What the module is for stands in when none of its steps are on screen. */
function stepsOf(id: ModuleId): DriveStep[] {
  const steps = TOUR[id].steps
    .filter(({ anchor }) => findAnchor(anchor))
    .map(({ anchor, title, text }) => ({
      // Looked up each time: React may have drawn it again since.
      element: () => findAnchor(anchor) ?? findTitle(),
      popover: { title, description: text },
    }));
  if (steps.length) return steps;
  return [{ element: findTitle, popover: { title: labelOf(id), description: TOUR[id].pitch } }];
}

function addSkip({ footer }: PopoverDOM, label: string) {
  const skip = document.createElement("button");
  skip.type = "button";
  skip.className = "tour-skip";
  skip.textContent = `Saltar ${label}`;
  skip.addEventListener("click", nextModule);
  footer.append(skip);
}

function finish() {
  nextModule();
  pushToast({ message: "Terminaste el recorrido. Puedes repetirlo en Ajustes.", type: "success" });
}

/** Mounted as `modules[at]` is on screen. Loaded only then, with driver.js. */
export default function TourStage({ tour }: { tour: Tour }) {
  const { modules, at, backwards } = tour;

  useEffect(() => {
    const id = modules[at];
    const isFirst = at === 0;
    const isLast = at === modules.length - 1;
    const gone = new AbortController();
    let close = () => {};

    pageSettled(gone.signal).then(
      () => {
        const steps = stepsOf(id);
        const still = prefersReducedMotion();
        const stage = driver({
          steps,
          animate: !still,
          duration: 250,
          smoothScroll: !still,
          scrollIntoView: { block: "center" },
          overlayOpacity: 0.55,
          // A finger that misses a button would end the tour.
          overlayClickBehavior: "none",
          disableActiveInteraction: true,
          stagePadding: 6,
          stageRadius: 16,
          popoverClass: "tour-popover",
          showProgress: true,
          progressText:
            steps.length > 1 ? `${labelOf(id)} · {{current}} de {{total}}` : labelOf(id),
          prevBtnText: "Atrás",
          nextBtnText: "Siguiente",
          doneBtnText: isLast ? "Terminar" : "Siguiente módulo",
          closeBtnLabel: "Salir del recorrido",
          onPrevClick: () => (stage.isFirstStep() ? previousModule() : stage.movePrevious()),
          onDoneClick: isLast ? finish : nextModule,
          onPopoverRender: (popover) => {
            if (stage.isFirstStep()) {
              // driver.js turns it off here, but there may be a module before.
              popover.previousButton.disabled = isFirst;
              popover.previousButton.classList.remove("driver-popover-btn-disabled");
              if (isFirst) popover.previousButton.style.display = "none";
            }
            if (!isLast && !stage.isLastStep()) addSkip(popover, labelOf(id));
          },
          onDestroyed: (_element, _step, { reason }) => {
            if (reason !== "close" && reason !== "escape") return;
            leaveTour();
            pushToast({ message: "Puedes seguir el recorrido en Ajustes, en Preferencias." });
          },
        });
        close = stage.destroy;
        stage.drive(backwards ? steps.length - 1 : 0);
      },
      () => undefined,
    );

    return () => {
      gone.abort();
      close();
    };
  }, [modules, at, backwards]);

  return null;
}
