import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { place, travelServer } from "@/test/travelServer";

import { TravelHome } from "../travel/TravelHome";
import { ToastStack } from "../ui/ToastStack";

const PLAYED = "fh-travel-journey";
let reduced = false;

const open = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TravelHome year={2026} />
      <ToastStack />
    </QueryClientProvider>,
  );
const land = (code: string) => document.querySelector(`[data-code="${code}"]`)!;
const statusOf = (code: string) => land(code).getAttribute("data-status");
const figure = (name: string) => screen.getByText(name, { selector: "dt" }).nextElementSibling!.textContent;
const list = () => screen.getByRole("region", { name: "Tus lugares" });
const card = (name: string) => screen.findByRole("region", { name });
const click = (name: string | RegExp, within_?: HTMLElement) =>
  fireEvent.click((within_ ? within(within_) : screen).getByRole("button", { name }));

beforeEach(() => {
  reduced = false;
  sessionStorage.setItem(PLAYED, "1");
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reduced && query.includes("reduce"), addEventListener() {}, removeEventListener() {},
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Viajes", () => {
  it("starts with the grey map and what to do", async () => {
    travelServer();
    open();
    expect(await screen.findByText("Toca un país o agrega tu primer lugar")).toBeInTheDocument();
    expect(document.querySelectorAll('[data-status="visited"], [data-status="wish"]')).toHaveLength(0);
    expect(screen.queryByRole("button", { name: "Ver mi recorrido" })).toBeNull();
  });

  it("shows the same places on the map, in the figures and in the list", async () => {
    const server = travelServer([
      place("a", "home", "CO", { city: "Medellín", latitude: 6.27, longitude: -75.57 }),
      place("b", "visited", "PE", { year: 2019 }), place("c", "wish", "JP"), place("d", "visited", "SG"),
    ]);
    open();
    await screen.findByText("Colombia");
    expect([..."CO PE JP SG FR".split(" ")].map(statusOf)).toEqual(["visited", "visited", "wish", "visited", "none"]);
    expect(["Países", "Ciudades", "Continentes", "Quiero ir"].map(figure)).toEqual(["3", "1", "2 de 5", "1"]);
    expect(within(list()).getByText("Vivo aquí")).toBeInTheDocument();
    expect(within(list()).getByText("2019")).toBeInTheDocument();
    expect(within(list()).queryByText("Japón")).toBeNull();
    fireEvent.click(within(list()).getByRole("radio", { name: "Quiero ir" }));
    expect(within(list()).getByText("Japón")).toBeInTheDocument();
    // The cities are heavy: only the panel asks for them.
    expect(server.files).toEqual(["/travel/map.v1.json"]);
  });

  it("marks a point country over its neighbours, which would cover it", async () => {
    travelServer([place("a", "visited", "VA")]);
    open();
    await waitFor(() => expect(land("VA")).toBeTruthy());
    const marks = document.querySelector(".travel-mark-visited")!;
    expect(marks.getAttribute("d")).toBe(land("VA").getAttribute("d"));
  });

  it("turns a wish into a visit from the country's card", async () => {
    const server = travelServer([place("a", "wish", "JP")]);
    open();
    await waitFor(() => expect(land("JP")).toBeTruthy());
    fireEvent.click(land("JP"));
    const japan = await card("Japón");
    click(/^Ya fui/, japan);
    await waitFor(() => expect(statusOf("JP")).toBe("visited"));
    expect(figure("Países")).toBe("1");
    expect(figure("Quiero ir")).toBe("0");
    expect(server.calls).toEqual([{ method: "PATCH", path: "/a", body: { status: "visited" } }]);
    const year = within(japan).getByLabelText("Año de Japón");
    fireEvent.change(year, { target: { value: "2027" } });
    fireEvent.blur(year);
    expect(within(japan).getByRole("alert")).toHaveTextContent("Entre 1900 y 2026");
    fireEvent.change(year, { target: { value: "2018" } });
    fireEvent.blur(year);
    await waitFor(() => expect(server.places[0].year).toBe(2018));
  });

  it("marks a country with one tap, and removing it can be undone", async () => {
    const server = travelServer();
    open();
    await waitFor(() => expect(land("FR")).toBeTruthy());
    fireEvent.click(land("FR"));
    click("Estuve aquí", await card("Francia"));
    await waitFor(() => expect(server.places).toHaveLength(1));
    await waitFor(() => expect(screen.getByRole("button", { name: "Quitar Francia" })).toBeEnabled());
    click("Quitar Francia");
    await waitFor(() => expect(statusOf("FR")).toBe("none"));
    await waitFor(() => expect(server.places).toHaveLength(0));
    click("Deshacer");
    await waitFor(() => expect(statusOf("FR")).toBe("visited"));
    expect(screen.queryByRole("button", { name: "Deshacer" })).toBeNull();
    await waitFor(() => expect(server.places).toHaveLength(1));
  });

  it("puts everything back when a change is not saved", async () => {
    const server = travelServer([place("a", "wish", "JP")]);
    open();
    await waitFor(() => expect(land("JP")).toBeTruthy());
    fireEvent.click(land("JP"));
    server.fail = true;
    click(/^Ya fui/, await card("Japón"));
    expect(await screen.findByText("No se pudo")).toBeInTheDocument();
    await waitFor(() => expect(statusOf("JP")).toBe("wish"));
  });

  it("adds a city found without its accent", async () => {
    const server = travelServer();
    open();
    fireEvent.click((await screen.findAllByRole("button", { name: "Agregar lugar" }))[0]);
    const panel = screen.getByRole("dialog", { name: "Agregar lugar" });
    fireEvent.change(within(panel).getByRole("searchbox"), { target: { value: "medellin" } });
    fireEvent.click(await within(panel).findByRole("button", { name: /^Medellín.*Antioquia, Colombia/ }));
    fireEvent.change(within(panel).getByLabelText("Año (opcional)"), { target: { value: "2015" } });
    click("Guardar", panel);
    await waitFor(() => expect(server.calls[0]?.body).toEqual({
      status: "visited", country_code: "CO", city: "Medellín", latitude: 6.2769, longitude: -75.577, year: 2015,
    }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(statusOf("CO")).toBe("visited");
    // At once, while the panel is still sliding out: it starts over.
    click("Agregar lugar");
    expect(within(screen.getByRole("dialog")).getByRole("searchbox")).toHaveValue("");
  });

  it("turns the wish into the visit when the same place is added", async () => {
    const server = travelServer([place("a", "wish", "CO", { city: "Medellín" })]);
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Agregar lugar" }));
    const panel = screen.getByRole("dialog");
    fireEvent.change(within(panel).getByRole("searchbox"), { target: { value: "medellin" } });
    fireEvent.click(await within(panel).findByRole("button", { name: /^Medellín.*Antioquia/ }));
    click("Guardar", panel);
    await waitFor(() => expect(server.calls).toEqual([
      { method: "PATCH", path: "/a", body: { status: "visited", year: null } },
    ]));
    expect(figure("Quiero ir")).toBe("0");
  });

  it("keeps a city that is not on the list under its country, without a point", async () => {
    const server = travelServer();
    open();
    fireEvent.click((await screen.findAllByRole("button", { name: "Agregar lugar" }))[0]);
    const panel = screen.getByRole("dialog");
    fireEvent.change(within(panel).getByRole("searchbox"), { target: { value: "Aguas Calientitas" } });
    fireEvent.click(await within(panel).findByRole("button", { name: /Usar “Aguas Calientitas”/ }));
    click("Guardar", panel);
    expect(within(panel).getByRole("alert")).toHaveTextContent("Elige el país");
    fireEvent.change(within(panel).getByLabelText("País"), { target: { value: "PE" } });
    fireEvent.click(within(panel).getByRole("radio", { name: "Quiero ir" }));
    expect(within(panel).queryByLabelText("Año (opcional)")).toBeNull();
    click("Guardar", panel);
    await waitFor(() => expect(server.calls[0]?.body).toEqual({
      status: "wish", country_code: "PE", city: "Aguas Calientitas", latitude: null, longitude: null, year: null,
    }));
  });

  it("lets one finger scroll the page, until the map is closer", async () => {
    travelServer();
    open();
    const map = await screen.findByRole("img", { name: /Mapa del mundo/ });
    // `fireEvent` answers false when the page kept the gesture for itself.
    const slide = (fingers: number) =>
      fireEvent.touchMove(map, { touches: Array(fingers).fill({ clientX: 0, clientY: 0 }), cancelable: true });
    expect([slide(1), slide(2)]).toEqual([true, false]);
    click("Acercar");
    expect(slide(1)).toBe(false);
    click("Alejar");
    expect(slide(1)).toBe(true);
  });

  it("offers to retry when the map does not load", async () => {
    const server = travelServer([place("a", "visited", "PE")]);
    server.mapFails = true;
    open();
    const retry = await screen.findByRole("button", { name: "Reintentar" });
    server.mapFails = false;
    fireEvent.click(retry);
    expect(await screen.findByText("Perú")).toBeInTheDocument();
  });
});

describe("the journey", () => {
  const trip = () => travelServer([
    place("h", "home", "CO"), place("a", "visited", "PE", { year: 2019 }),
    place("b", "visited", "ES", { year: 2022, city: "Madrid", latitude: 40.4, longitude: -3.7 }), place("w", "wish", "JP"),
  ]);

  it("plays by itself once per session, year by year, and can be stopped", async () => {
    sessionStorage.removeItem(PLAYED);
    trip();
    const { unmount } = open();
    const stop = await screen.findByRole("button", { name: "Detener" });
    expect([statusOf("CO"), statusOf("ES"), statusOf("JP")]).toEqual(["visited", "none", "none"]);
    expect(await screen.findByText("2019 · Perú")).toBeInTheDocument();
    expect(document.querySelectorAll(".travel-line").length).toBe(1);
    await waitFor(() => expect(statusOf("PE")).toBe("visited"), { timeout: 3000 });
    fireEvent.click(stop);
    expect([statusOf("ES"), statusOf("JP")]).toEqual(["visited", "wish"]);
    expect(document.querySelectorAll(".travel-line").length).toBe(0);
    unmount();
    open();
    expect(await screen.findByRole("button", { name: "Ver mi recorrido" })).toBeInTheDocument();
  });

  it("ends with the wishes and the whole map", async () => {
    trip();
    open();
    const play = await screen.findByRole("button", { name: "Ver mi recorrido" });
    vi.useFakeTimers();
    fireEvent.click(play);
    expect(statusOf("JP")).toBe("none");
    for (let t = 0; t < 15_000; t += 100) act(() => vi.advanceTimersByTime(100));
    expect(statusOf("JP")).toBe("wish");
    expect(screen.getByRole("button", { name: "Ver mi recorrido" })).toBeInTheDocument();
  });

  it("changes colors at once when there are too many places to wait for each", async () => {
    sessionStorage.removeItem(PLAYED);
    travelServer(Array.from({ length: 60 }, (_, i) => place(`p${i}`, "visited", "PE", { year: 1950 + i })));
    open();
    await screen.findByRole("button", { name: "Detener" });
    expect(document.querySelector(".travel-map")).toHaveAttribute("data-hurried");
    click("Detener");
    expect(document.querySelector(".travel-map")).not.toHaveAttribute("data-hurried");
  });

  it("outlines the chosen country, but not over the journey", async () => {
    trip();
    open();
    const play = await screen.findByRole("button", { name: "Ver mi recorrido" });
    fireEvent.click(land("PE"));
    expect(document.querySelectorAll(".travel-selected")).toHaveLength(1);
    fireEvent.click(play);
    expect(document.querySelectorAll(".travel-selected")).toHaveLength(0);
  });

  it("draws no lines without a home", async () => {
    sessionStorage.removeItem(PLAYED);
    travelServer([place("a", "visited", "PE", { year: 2019 })]);
    open();
    expect(await screen.findByText("2019 · Perú")).toBeInTheDocument();
    expect(document.querySelectorAll(".travel-line").length).toBe(0);
  });

  it("does not move for who asked for less motion", async () => {
    reduced = true;
    sessionStorage.removeItem(PLAYED);
    trip();
    open();
    await waitFor(() => expect(statusOf("JP")).toBe("wish"));
    expect(statusOf("ES")).toBe("visited");
    expect(screen.queryByRole("button", { name: /recorrido|Detener/ })).toBeNull();
  });
});
