import { useMutation } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { components } from "@/lib/api/generated/schema";
import { Providers } from "@/lib/query";
import { subscribeToast } from "@/lib/toast";
import { useBrowserSearch } from "@/test/browserSearch";

vi.mock("next/navigation", () => ({
  usePathname: () => window.location.pathname,
  useSearchParams: () => useBrowserSearch(),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

import { HubShell } from "../hub/HubShell";

type Notice = components["schemas"]["NoticeResponse"];

const notice = (over: Partial<Notice>): Notice => ({
  key: "card_payment:c1:2026-12-30", kind: "card_payment", state: "soon", subject_id: "c1",
  name: "Visa", due_on: "2026-12-30", days_left: 5, can_dismiss: true, ...over,
});
const OVERDUE = notice({
  key: "debt_installment:d1:2026-12-20", kind: "debt_installment", state: "overdue",
  subject_id: "d1", name: "Moto", due_on: "2026-12-20", days_left: -5, can_dismiss: false,
});
const EXCEEDED = notice({
  key: "budget_exceeded:k1:2026-12", kind: "budget", state: "exceeded", subject_id: "k1",
  name: "Comida", due_on: null, days_left: null,
});
const NEAR = notice({
  key: "budget_near:k2:2026-12", kind: "budget", state: "near", subject_id: "k2",
  name: "Transporte", due_on: null, days_left: null,
});

let notices: Notice[];
let reads: number;
let dismissed: string[];
let status: number;
/** Holds the answer to a dismissal until the test lets it through. */
let answer: Promise<void>;

/** Any screen that writes something: a payment, a limit, a purchase. */
function Payment() {
  const pay = useMutation({ mutationFn: async () => undefined });
  return <button onClick={() => pay.mutate()}>Pagar</button>;
}

function show() {
  return render(
    <Providers>
      <HubShell user={{ id: "u1", display_name: "Daniel", photo_url: null }}>
        <Payment />
      </HubShell>
    </Providers>,
  );
}

// Drawn twice, in the phone header and in the sidebar: CSS shows one of them.
const bell = async (name: string) => (await screen.findAllByRole("button", { name }))[0];
const open = async (name: string) => {
  fireEvent.click(await bell(name));
  return screen.getByRole("dialog", { name: "Avisos" });
};

beforeEach(() => {
  notices = [];
  reads = 0;
  dismissed = [];
  status = 200;
  answer = Promise.resolve();
  window.history.replaceState(null, "", "/finanzas?tab=debts");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/dismiss")) {
      const { key } = JSON.parse(String(init?.body));
      await answer;
      if (status !== 200) return Response.json({ title: "Falló" }, { status });
      dismissed.push(key);
      notices = notices.filter((n) => n.key !== key);
      return new Response(null, { status: 204 });
    }
    reads += 1;
    return status === 200
      ? Response.json({ notices })
      : Response.json({ title: "Falló" }, { status });
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe("the bell", () => {
  it("shows how many notices there are", async () => {
    notices = [OVERDUE, notice({})];
    show();
    expect(await bell("Avisos: 2 pendientes")).toHaveTextContent("2");
  });

  it("says one in the singular and shows no number for none", async () => {
    notices = [notice({})];
    show();
    const one = await bell("Avisos: 1 pendiente");
    notices = [];
    fireEvent.click(screen.getByRole("button", { name: "Pagar" }));
    await waitFor(() => expect(one).toHaveAccessibleName("Avisos"));
    expect(one).toHaveTextContent("");
  });

  it("is updated by anything recorded, without reloading", async () => {
    notices = [notice({})];
    show();
    await bell("Avisos: 1 pendiente");
    const before = reads;

    notices = [];
    fireEvent.click(screen.getByRole("button", { name: "Pagar" }));

    await bell("Avisos");
    expect(reads).toBe(before + 1);
  });

  it("fails quietly and explains itself when opened", async () => {
    const toasts = vi.fn();
    const stop = subscribeToast(toasts);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    status = 500;
    show();
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    vi.useRealTimers();

    const sheet = await open("Avisos");
    expect(within(sheet).getByText("No se pudo cargar")).toBeInTheDocument();
    expect(within(sheet).queryByText("Estás al día")).toBeNull();
    expect(toasts).not.toHaveBeenCalled();
    stop();
  });
});

describe("the list", () => {
  it("is outside every glass element, which would trap it", async () => {
    show();
    const sheet = await open("Avisos");
    expect(sheet.parentElement!.closest(".hub-glass")).toBeNull();
    expect(sheet.closest('[data-space="personal"]')).not.toBeNull();
  });

  it("says so when there is nothing", async () => {
    show();
    const sheet = await open("Avisos");
    expect(await within(sheet).findByText("Estás al día")).toBeInTheDocument();
  });

  it("takes each notice to its card, debt or budget, in words", async () => {
    notices = [OVERDUE, notice({}), EXCEEDED, NEAR];
    show();
    const sheet = await open("Avisos: 4 pendientes");

    const links = within(sheet).getAllByRole("link");
    expect(links.map((a) => [a.getAttribute("href"), a.textContent])).toEqual([
      ["/finanzas/deudas/d1", "MotoEn mora: venció el 20 dic"],
      ["/finanzas/tarjetas/c1", "VisaVence en 5 días, el 30 dic"],
      ["/personal/presupuestos?vista=categorias", "ComidaPresupuesto superado"],
      ["/personal/presupuestos?vista=categorias", "TransporteCerca del límite del presupuesto"],
    ]);
    const tone = (text: RegExp) => within(sheet).getByText(text).className;
    expect(tone(/En mora/)).toContain("text-danger");
    expect(tone(/Presupuesto superado/)).toContain("text-danger");
    expect(tone(/Vence en/)).toContain("text-warning");
    expect(tone(/Cerca del/)).toContain("text-warning");
  });

  it.each([
    [0, "Vence hoy"],
    [1, "Vence mañana"],
    [2, "Vence en 2 días, el 30 dic"],
  ])("with %i days left says %s", async (days_left, text) => {
    notices = [notice({ days_left })];
    show();
    const sheet = await open("Avisos: 1 pendiente");
    expect(within(sheet).getByText(text)).toBeInTheDocument();
  });

  it("dismisses one, but never an overdue payment", async () => {
    notices = [OVERDUE, notice({})];
    show();
    const sheet = await open("Avisos: 2 pendientes");
    expect(within(sheet).queryByRole("button", { name: "Descartar el aviso de Moto" })).toBeNull();

    fireEvent.click(within(sheet).getByRole("button", { name: "Descartar el aviso de Visa" }));

    await waitFor(() => expect(within(sheet).queryByText("Visa")).toBeNull());
    await waitFor(() => expect(dismissed).toEqual(["card_payment:c1:2026-12-30"]));
    expect(within(sheet).getByText("Moto")).toBeInTheDocument();
  });

  it("brings the notice back when dismissing fails", async () => {
    notices = [notice({})];
    show();
    const sheet = await open("Avisos: 1 pendiente");
    status = 409;
    let fail = () => {};
    answer = new Promise((resolve) => { fail = resolve; });
    fireEvent.click(within(sheet).getByRole("button", { name: "Descartar el aviso de Visa" }));
    await waitFor(() => expect(within(sheet).queryByText("Visa")).toBeNull());
    fail();
    expect(await within(sheet).findByText("Visa")).toBeInTheDocument();
  });

  it("closes with Back and leaves the page where it was", async () => {
    show();
    await open("Avisos");
    expect(window.location.search).toBe("?tab=debts&avisos=1");
    act(() => window.history.back());
    await waitFor(() => expect(window.location.search).toBe("?tab=debts"));
  });
});
