import {
  IconBookOpen,
  IconBriefcase,
  IconForkKnife,
  IconGameController,
  IconGift,
  IconHeart,
  IconListChecks,
  IconMap,
  IconMusicNotes,
  IconShoppingCart,
  IconTelevision,
  IconWrench,
  type IconComponent,
} from "@/components/ui/Icons";
import type { components } from "@/lib/api/generated/schema";

export type MemberList = components["schemas"]["ListResponse"];
export type ListItem = components["schemas"]["ItemResponse"];
export type ListKind = MemberList["kind"];
export type ListSide = "todo" | "done";

export const LISTS_HREF = "/personal/listas";

interface KindText {
  label: string;
  about: string;
  /** What a new one of its kind starts with. */
  icon: string;
  todo: string;
  done: string;
  add: string;
}

export const KINDS: Record<ListKind, KindText> = {
  buy: {
    label: "Para comprar", about: "Con precio, grupo y prioridad.", icon: "cart",
    todo: "Por comprar", done: "Comprado", add: "Agrega algo que quieras comprar",
  },
  watch: {
    label: "Para ver, leer o jugar", about: "Guarda por dónde vas.", icon: "tv",
    todo: "Pendiente", done: "Terminado", add: "Agrega un título",
  },
  plain: {
    label: "Sencilla", about: "Solo marcar lo que ya está.", icon: "check",
    todo: "Pendiente", done: "Hecho", add: "Agrega algo",
  },
};

/** What the API keeps is the key, so a drawing can change. */
export const LIST_ICONS: Record<string, { label: string; Icon: IconComponent }> = {
  cart: { label: "Carrito", Icon: IconShoppingCart },
  gift: { label: "Regalo", Icon: IconGift },
  book: { label: "Libro", Icon: IconBookOpen },
  tv: { label: "Televisor", Icon: IconTelevision },
  game: { label: "Videojuego", Icon: IconGameController },
  music: { label: "Música", Icon: IconMusicNotes },
  food: { label: "Comida", Icon: IconForkKnife },
  map: { label: "Mapa", Icon: IconMap },
  heart: { label: "Corazón", Icon: IconHeart },
  work: { label: "Trabajo", Icon: IconBriefcase },
  tools: { label: "Herramienta", Icon: IconWrench },
  check: { label: "Lista", Icon: IconListChecks },
};

export const listIcon = (key: string): IconComponent => (LIST_ICONS[key] ?? LIST_ICONS.check).Icon;

export const PRIORITIES = [
  { value: "none", label: "Ninguna" },
  { value: "high", label: "Alta" },
  { value: "medium", label: "Media" },
  { value: "low", label: "Baja" },
] as const;

export const NAME_MAX = 200;
/** What the API takes in one call. */
export const LINES_MAX = 200;

const BULLET = /^(?:•|(?:[-*+–—◦▪·]|\d{1,3}[.)])(?=\s|$))\s*/;
const BOX = /^(?:\[[ xX]?\]|[☐☑☒✓✔])\s*/;

/** Each line of a text as the name of a thing, as it would have been typed. */
export function linesOf(text: string): string[] {
  return text
    .split(/[\r\n\u2028\u2029]+/)
    .map((line) => {
      const name = line.replaceAll("\0", "").trim().replace(BULLET, "").replace(BOX, "").trim();
      return [...name].slice(0, NAME_MAX).join("").trim();
    })
    .filter(Boolean);
}

const plain = (text: string) =>
  text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();

export interface Hit {
  list: MemberList;
  item: ListItem;
}

export function searchLists(lists: readonly MemberList[], text: string): Hit[] {
  const wanted = plain(text);
  if (!wanted) return [];
  return lists.flatMap((list) =>
    list.items.filter(({ name }) => plain(name).includes(wanted)).map((item) => ({ list, item })),
  );
}

export const isDone = ({ status }: ListItem) => status === "done";

export function countLabel({ kind, items }: MemberList): string {
  if (items.length === 0) return "Vacía";
  const left = items.filter((item) => !isDone(item)).length;
  if (left === 0) return "Todo listo";
  if (kind === "buy") return `${left} por comprar`;
  return `${left} ${left === 1 ? "pendiente" : "pendientes"}`;
}

export const groupsOf = ({ items }: MemberList): string[] => [
  ...new Set(items.flatMap(({ group_name }) => group_name ?? [])),
];

export interface Block {
  key: string;
  title: string | null;
  /** Only when there is something to add up. */
  subtotal: number | null;
  items: ListItem[];
}

/** One side of a list as it is read: what is under way, each group, the rest. */
export function blocksOf(list: MemberList, side: ListSide): Block[] {
  const shown = list.items.filter((item) => isDone(item) === (side === "done"));
  const underWay = list.kind === "watch" ? shown.filter(({ status }) => status === "doing") : [];
  const byGroup = new Map<string | null, ListItem[]>();
  for (const item of shown) {
    if (underWay.includes(item)) continue;
    const group = byGroup.get(item.group_name);
    if (group) group.push(item);
    else byGroup.set(item.group_name, [item]);
  }
  const loose = byGroup.get(null);
  byGroup.delete(null);

  const subtotal = (name: string | null) => {
    if (list.kind !== "buy") return null;
    const total = list.groups.find((group) => group.name === name);
    return (side === "done" ? total?.done_minor : total?.todo_minor) || null;
  };
  const blocks: Block[] = [...byGroup].map(([name, items]) => ({
    key: `group:${name}`, title: name, subtotal: subtotal(name), items,
  }));
  if (underWay.length) {
    blocks.unshift({ key: "doing", title: "En curso", subtotal: null, items: underWay });
  }
  if (loose) {
    const alone = blocks.length === 0;
    blocks.push({
      key: "loose",
      title: alone ? null : list.kind === "buy" ? "Sin grupo" : side === "done" ? "Sin grupo" : "Pendiente",
      subtotal: alone ? null : subtotal(null),
      items: loose,
    });
  }
  return blocks;
}

/** The address of what was typed, null without any, undefined if it is not one. */
export function webLink(typed: string): string | null | undefined {
  const text = typed.trim();
  if (!text) return null;
  const url = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  return /^https?:\/\/[^\s/:?#@]+\.[^\s/:?#@]{2,}([/:?#]\S*)?$/i.test(url) ? url : undefined;
}
