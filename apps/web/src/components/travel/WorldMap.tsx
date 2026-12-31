"use client";

import { memo, useMemo } from "react";

import { ChipChoice } from "@/components/ui/filters";
import { IconMinus, IconPause, IconPlay, IconPlus } from "@/components/ui/Icons";
import { CONTINENTS, project, type Country, type Point, type TravelMap } from "@/lib/travel/map";
import { countryStatuses, statusSide, type CountryStatus, type Place } from "@/lib/travel/places";

import { useJourney } from "./useJourney";
import { useMapView, VIEW_HEIGHT, VIEW_WIDTH, type Region } from "./useMapView";

const REGION_OPTIONS = (["Mundo", ...CONTINENTS] as Region[]).map((value) => ({
  value, label: value,
}));
/** How near a tap has to be to one of the small countries, in pixels. */
const REACH = { sea: 16, land: 5 };

/** A round dot that keeps its size at any zoom: the end cap of a line without length. */
const dots = (points: Point[]) => points.map(([x, y]) => `M${x},${y}h.01`).join("");

const CountryShape = memo(function CountryShape({
  country,
  status,
}: {
  country: Country;
  status?: CountryStatus;
}) {
  return (
    <path
      d={country.path ?? dots([country.center])}
      data-code={country.code}
      data-status={status ?? "none"}
      className={country.path ? "travel-land" : "travel-islet"}
    />
  );
});

/** Apart, so that a step of the journey that paints nothing does not go over them all. */
const Countries = memo(function Countries({
  lands,
  islets,
  statuses,
}: {
  lands: Country[];
  islets: Country[];
  statuses: Map<string, CountryStatus>;
}) {
  const shape = (country: Country) => (
    <CountryShape key={country.code} country={country} status={statuses.get(country.code)} />
  );
  return (
    <g className="travel-countries">
      {lands.map(shape)}
      {/* The Vatican and the like are inside another country: over it, and with an edge. */}
      <path d={dots(islets.map(({ center }) => center))} className="travel-mark travel-islet-edge" />
      {islets.map(shape)}
      {lands.map(({ code, path }) =>
        statuses.get(code) === "wish" ? (
          <path key={code} d={path!} className="travel-wish-edge" />
        ) : null,
      )}
    </g>
  );
});

/** The country drawn there. Asked only on a tap: following the pointer over so
    many coastlines, as the browser would, makes every gesture start late. */
function landAt(world: SVGGElement, x: number, y: number): string | null {
  const point = world.ownerSVGElement!.createSVGPoint();
  Object.assign(point, { x, y });
  for (const land of world.querySelectorAll<SVGPathElement>(".travel-land")) {
    const box = land.getBBox();
    const near = x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
    if (near && land.isPointInFill(point)) return land.dataset.code!;
  }
  return null;
}

function Legend() {
  const swatch = "h-3 w-3 flex-none";
  return (
    <ul aria-label="Leyenda" className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-muted">
      <li className="flex items-center gap-2">
        <span aria-hidden="true" className={`${swatch} rounded-[4px] bg-brand`} />
        Estuve
      </li>
      <li className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className={`${swatch} rounded-[4px] border border-dashed border-brand bg-brand-tint`}
        />
        Quiero ir
      </li>
      <li className="flex items-center gap-2">
        <span aria-hidden="true" className={`${swatch} rounded-full border-2 border-brand p-0.5`}>
          <span className="block h-full w-full rounded-full bg-brand" />
        </span>
        Vivo aquí
      </li>
    </ul>
  );
}

/** From home to there, bending away from the equator like the lines of a flight map. */
function arc([x1, y1]: Point, [x2, y2]: Point): string {
  const lift = Math.hypot(x2 - x1, y2 - y1) * 0.25;
  return `M${x1},${y1}Q${(x1 + x2) / 2},${(y1 + y2) / 2 - lift} ${x2},${y2}`;
}

export function WorldMap({
  map,
  places,
  selected,
  onSelect,
}: {
  map: TravelMap;
  places: Place[];
  selected: string | null;
  onSelect: (code: string) => void;
}) {
  const top = -(VIEW_HEIGHT - map.height) / 2;
  const { svg, group, overlay, zoomed, region, show, step, locate, wasDragged } = useMapView(top);
  const journey = useJourney(places);

  const countries = useMemo(() => new Map(map.countries.map((c) => [c.code, c])), [map]);
  const lands = useMemo(() => map.countries.filter((c) => c.path), [map]);
  const islets = useMemo(() => map.countries.filter((c) => !c.path), [map]);
  const statuses = useMemo(() => countryStatuses(journey.shown), [journey.shown]);

  const pointOf = (place: Place): Point =>
    place.latitude !== null && place.longitude !== null
      ? project(map, place.longitude, place.latitude)
      : (countries.get(place.country_code)?.center ?? [0, 0]);

  const marks = useMemo(() => {
    const points: Record<CountryStatus, Point[]> = { visited: [], wish: [] };
    for (const place of journey.shown) {
      if (place.status === "home" || place.latitude === null || place.longitude === null) continue;
      points[statusSide(place)].push(project(map, place.longitude, place.latitude));
    }
    // Again over the rest: the grey point of a neighbour may cover it.
    for (const { code, center } of islets) {
      const status = statuses.get(code);
      if (status) points[status].push(center);
    }
    return { visited: dots(points.visited), wish: dots(points.wish) };
  }, [journey.shown, map, islets, statuses]);

  const homePlace = places.find((place) => place.status === "home");
  const home = homePlace && pointOf(homePlace);
  const outlined = selected && !journey.playing ? countries.get(selected) : undefined;
  const { current, previous } = journey;

  function onTap(event: React.MouseEvent) {
    if (wasDragged()) return;
    const at = locate(event.clientX, event.clientY);
    const under =
      (event.target as Element).getAttribute("data-code")
      ?? (event.target === svg.current ? landAt(group.current!, at.x, at.y) : null);
    // An islet is a few pixels wide: nearly touching it is enough.
    const reach = (under ? REACH.land : REACH.sea) * at.px;
    const [near] = islets
      .map(({ code, center: [x, y] }) => ({ code, far: Math.hypot(x - at.x, y - at.y) }))
      .filter(({ far }) => far <= reach)
      .sort((a, b) => a.far - b.far);
    const code = near?.code ?? under;
    if (!code) return;
    journey.stop();
    onSelect(code);
  }

  const been = [...statuses.values()].filter((status) => status === "visited").length;
  const currentName = current
    ? [
        current.place.year,
        [current.place.city, countries.get(current.place.country_code)?.name].filter(Boolean).join(", "),
      ].filter(Boolean).join(" · ")
    : journey.playing ? "Y a donde quiero ir" : null;
  const round =
    "hub-press hub-glass flex h-11 w-11 items-center justify-center rounded-full text-brand shadow-sm";

  return (
    <section aria-label="Mapa" className="hub-card flex min-w-0 flex-col gap-3 p-4">
      <div className="flex min-h-[44px] flex-wrap items-center justify-between gap-2">
        <p className="tabular min-w-0 flex-1 text-lg font-semibold leading-6">
          {currentName ?? (places.length ? "Mi mapa" : "Toca un país o agrega tu primer lugar")}
        </p>
        {journey.canPlay ? (
          <button
            type="button"
            onClick={() => {
              if (journey.playing) return journey.stop();
              show("Mundo");
              journey.play();
            }}
            className="hub-press flex min-h-[44px] items-center gap-2 rounded-full bg-brand-tint px-4 text-sm font-semibold text-brand"
          >
            {journey.playing ? <IconPause /> : <IconPlay />}
            {journey.playing ? "Detener" : "Ver mi recorrido"}
          </button>
        ) : null}
      </div>

      <div className="relative">
      {/* On a phone every pixel of width is map. */}
      <div className="relative max-sm:-mx-4">
        <svg
          ref={svg}
          viewBox={`0 ${top} ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
          role="img"
          aria-label={`Mapa del mundo con ${been} ${been === 1 ? "país visitado" : "países visitados"}. La lista tiene los mismos lugares.`}
          data-zoomed={zoomed || undefined}
          data-hurried={journey.hurried || undefined}
          onClick={onTap}
          className="travel-map w-full rounded-xl max-sm:rounded-none"
        >
          <g ref={group} className="travel-world">
            <Countries lands={lands} islets={islets} statuses={statuses} />
          </g>
        </svg>
        {/* Apart: while a line grows, the browser draws this again and not the world. */}
        <svg
          viewBox={`0 ${top} ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
          aria-hidden="true"
          className="travel-overlay pointer-events-none absolute inset-0 h-full w-full rounded-xl"
        >
          <g ref={overlay} className="travel-world">
            {outlined?.path ? <path d={outlined.path} className="travel-selected" /> : null}
            {home
              ? [previous, current].map((leg) =>
                  leg ? (
                    <path
                      key={leg.index}
                      d={arc(home, pointOf(leg.place))}
                      pathLength={1}
                      className="travel-line"
                      style={{
                        animationDuration: `${journey.lineMs}ms`,
                        animationDelay: `0ms, ${journey.lineMs * 1.2}ms`,
                      }}
                    />
                  ) : null,
                )
              : null}
            <path d={marks.wish} className="travel-mark travel-mark-edge" />
            <path d={marks.wish} className="travel-mark travel-mark-wish" />
            <path d={marks.visited} className="travel-mark travel-mark-gap" />
            <path d={marks.visited} className="travel-mark travel-mark-visited" />
            {outlined && !outlined.path ? (
              <path d={dots([outlined.center])} className="travel-mark travel-mark-selected" />
            ) : null}
            {home ? (
              <>
                <path d={dots([home])} className="travel-mark travel-home-ring" />
                <path d={dots([home])} className="travel-mark travel-home-gap" />
                <path d={dots([home])} className="travel-mark travel-home-dot" />
              </>
            ) : null}
          </g>
        </svg>
        <div className="absolute bottom-2 right-2 flex gap-1.5 max-sm:right-6 sm:flex-col-reverse">
          <button type="button" aria-label="Alejar" onClick={() => step(false)} className={round}>
            <IconMinus />
          </button>
          <button type="button" aria-label="Acercar" onClick={() => step(true)} className={round}>
            <IconPlus />
          </button>
        </div>
      </div>
      {/* Over the sea where there is room for it, under the map on a phone. */}
      <div className="sm:hub-glass sm:absolute sm:bottom-2 sm:left-2 sm:rounded-full sm:px-3 sm:py-1.5 max-sm:mt-2">
        <Legend />
      </div>
      </div>

      <ChipChoice
        label="Zona del mapa"
        options={REGION_OPTIONS}
        value={region ?? ("" as Region)}
        onChange={show}
      />
      {journey.still ? (
        <p className="text-xs text-text-muted">
          Tu dispositivo pide menos movimiento, así que el recorrido se muestra completo.
        </p>
      ) : null}
    </section>
  );
}
