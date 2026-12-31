import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ExercisePicker } from "../gym/ExercisePicker";
import { gymServer } from "@/test/gymServer";
import { user } from "@/test/gymUser";

const PRESS = "Press de banca con barra";

async function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ExercisePicker open onClose={() => undefined} onPick={() => undefined} />
    </QueryClientProvider>,
  );
  return row(PRESS, await screen.findAllByRole("listitem"));
}
const row = (name: string, rows = screen.getAllByRole("listitem")) =>
  within(rows.find((li) => li.textContent!.startsWith(name))!).getByRole("button", {
    name: new RegExp(`^${name}`),
  });
const thumb = (name: string) => screen.getByRole("button", { name: `Ver cómo se hace ${name}` });
const preview = () => screen.queryByRole("dialog", { name: PRESS });

/** jsdom has no PointerEvent, so what makes it a touch is added by hand. */
function pointer(target: Element, type: string, more: object = {}) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: 50, clientY: 50, ...more });
  Object.defineProperties(event, { isPrimary: { value: true }, pointerType: { value: "touch" } });
  fireEvent(target, event);
  return event;
}
const hold = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

afterEach(() => vi.useRealTimers());

describe("the preview of an exercise", () => {
  it("opens from its thumbnail, with both poses, the muscles and the steps", async () => {
    gymServer();
    await open();
    await user.click(thumb(PRESS));
    const sheet = within(preview()!);
    expect(sheet.getByRole("img", { name: `Inicio de ${PRESS}` })).toHaveAttribute(
      "src", expect.stringMatching(/^\/repdb\/[0-9a-f]{12}\/full\/bench-start\.webp$/),
    );
    expect(sheet.getByRole("img", { name: `Final de ${PRESS}` })).toHaveAttribute(
      "src", expect.stringContaining("bench-peak.webp"),
    );
    expect(preview()).toHaveTextContent("Pecho, Hombros");
    expect(preview()).toHaveTextContent("Tríceps");
    expect(await sheet.findByText("Baja la barra.")).toBeInTheDocument();
    expect(sheet.getByText("Pies firmes.")).toBeInTheDocument();
    // Looking is not choosing.
    expect(row(PRESS)).toHaveAttribute("aria-pressed", "false");
  });

  it("opens by holding the row, without choosing it when the finger lifts", async () => {
    gymServer();
    const press = await open();
    vi.useFakeTimers();
    pointer(press, "pointerdown");
    await hold(300);
    expect(preview()).toBeNull();
    await hold(200);
    expect(preview()).not.toBeNull();
    pointer(press, "pointerup");
    fireEvent.click(press, { detail: 1 });
    expect(press).toHaveAttribute("aria-pressed", "false");

    // The next touch counts again.
    pointer(press, "pointerdown");
    pointer(press, "pointerup");
    fireEvent.click(press, { detail: 1 });
    expect(press).toHaveAttribute("aria-pressed", "true");
  });

  it.each([
    ["the finger moves", "pointermove", { clientY: 65 }],
    ["the list scrolls", "pointercancel", {}],
    ["the finger lifts", "pointerup", {}],
  ])("does not open when %s", async (_, type, more) => {
    gymServer();
    const press = await open();
    vi.useFakeTimers();
    pointer(press, "pointerdown");
    await hold(200);
    pointer(press, type, more);
    await hold(1000);
    expect(preview()).toBeNull();
  });

  it("keeps the browser's own menu away from a finger", async () => {
    gymServer();
    const press = await open();
    pointer(press, "pointerdown");
    expect(pointer(press, "contextmenu").defaultPrevented).toBe(true);
    pointer(press, "pointercancel");
  });

  it("shows the muscle when there is no drawing, and the icon when nothing loads", async () => {
    gymServer();
    await open();
    const image = thumb("Jalón al pecho").querySelector("img")!;
    expect(image.src).toMatch(/muscle\/latissimus-dorsi\.webp$/);
    fireEvent.error(image);
    expect(thumb("Jalón al pecho").querySelector("img")).toBeNull();
    expect(thumb("Jalón al pecho").querySelector("svg")).not.toBeNull();

    // A drawing that does not load falls back to its muscle first.
    fireEvent.error(thumb(PRESS).querySelector("img")!);
    expect(thumb(PRESS).querySelector("img")!.src).toMatch(/pectoralis-major/);
  });

  it("asks for no steps when the exercise has none", async () => {
    const server = gymServer();
    await open();
    await user.click(thumb("Jalón al pecho"));
    expect(screen.getByRole("dialog", { name: "Jalón al pecho" })).toHaveTextContent("Dorsales");
    expect(server.calls.some((c) => c.path.startsWith("/exercises/"))).toBe(false);
  });

  it("shows no empty section when there is a drawing without steps", async () => {
    const server = gymServer();
    server.withoutGuide = true;
    await open();
    await user.click(thumb(PRESS));
    await screen.findAllByRole("img");
    expect(within(preview()!).queryByRole("heading", { name: "Instrucciones" })).toBeNull();
    expect(within(preview()!).queryByRole("heading", { name: "Consejos" })).toBeNull();
  });

  it("does not lead away from a list where things are being chosen", async () => {
    gymServer();
    await open();
    await user.click(thumb(PRESS));
    expect(within(preview()!).queryByRole("link")).toBeNull();
  });

  it("keeps the drawings when the steps do not arrive", async () => {
    const server = gymServer();
    await open();
    server.guideFails = true;
    await user.click(thumb(PRESS));
    const retry = await within(preview()!).findByRole("button", { name: "Reintentar" });
    expect(within(preview()!).getAllByRole("img")).toHaveLength(2);
    server.guideFails = false;
    await user.click(retry);
    expect(await within(preview()!).findByText("Baja la barra.")).toBeInTheDocument();
  });
});
