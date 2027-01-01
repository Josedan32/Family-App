import {
  IconBookOpen,
  IconBriefcase,
  IconDumbbell,
  IconForkKnife,
  IconGraduationCap,
  IconHeart,
  IconLaptop,
  IconMap,
  IconMusicNotes,
  IconNote,
  IconPopcorn,
  IconSparkle,
  IconUser,
  type IconComponent,
} from "@/components/ui/Icons";
import type { components } from "@/lib/api/generated/schema";
import { addDays, formatDayMonth, formatDayMonthYear, todayIn } from "@/lib/dates";

export type Area = components["schemas"]["AreaResponse"];
export type Note = components["schemas"]["NoteResponse"];
export type NoteSummary = components["schemas"]["NoteSummaryResponse"];
export type Written = Pick<Note, "title" | "body">;
export type Place = Pick<Note, "area_id" | "group_name" | "pinned">;

/** A note as the screen lists it. */
export type NoteRow = NoteSummary & { unsaved?: boolean };

export const TITLE_MAX = 200;
export const BODY_MAX = 100_000;
/** In the address, the notes that are in no area. */
export const NO_AREA = "ninguna";

/** What the API keeps is the key, so a drawing can change. */
export const AREA_ICONS: Record<string, { label: string; Icon: IconComponent }> = {
  study: { label: "Estudio", Icon: IconGraduationCap },
  work: { label: "Trabajo", Icon: IconBriefcase },
  laptop: { label: "Computador", Icon: IconLaptop },
  person: { label: "Persona", Icon: IconUser },
  sparkle: { label: "Destello", Icon: IconSparkle },
  popcorn: { label: "Crispetas", Icon: IconPopcorn },
  book: { label: "Libro", Icon: IconBookOpen },
  heart: { label: "Corazón", Icon: IconHeart },
  food: { label: "Comida", Icon: IconForkKnife },
  map: { label: "Mapa", Icon: IconMap },
  gym: { label: "Ejercicio", Icon: IconDumbbell },
  music: { label: "Música", Icon: IconMusicNotes },
};
export const FIRST_ICON = "book";

export const areaIcon = (area: Area | undefined): IconComponent =>
  area ? (AREA_ICONS[area.icon] ?? AREA_ICONS[FIRST_ICON]).Icon : IconNote;

export const isBlank = ({ title, body }: Written) =>
  !title.trim() && !body.replaceAll("&nbsp;", " ").trim();

const ENTITIES: Record<string, string> = { nbsp: " ", lt: "<", gt: ">", amp: "&", quot: '"' };

function plainLine(line: string): string {
  return line
    .replace(/^\s*(?:>\s*)*(?:#{1,6}\s+|[-+*]\s+(?:\[[ xX]\]\s+)?|\d{1,9}[.)]\s+)?/, "")
    .replace(/!?\[((?:\\.|[^\]\\])*)\]\([^)\s]*\)/g, "$1")
    .replace(/\\([!-/:-@[-`{-~])|[*`]|~~/g, (_, letter?: string) => letter ?? "")
    .replace(/&(nbsp|lt|gt|amp|quot);/g, (_, name: string) => ENTITIES[name])
    .replace(/\s+/g, " ")
    .trim();
}

/** What a text says, line by line and without the marks of its Markdown. */
export const plainLines = (body: string): string[] =>
  body
    .split("\n")
    .filter((line) => !/^\s*(?:```.*|(?:-\s*){3,}|(?:\*\s*){3,})$/.test(line))
    .map(plainLine)
    .filter(Boolean);

/** How a text begins, as the API says it in its list. */
export function excerptOf(body: string): string {
  const lines = plainLines(body.slice(0, 600));
  return lines
    .map((line, at) => (at === lines.length - 1 || /[.:;,?!…]$/.test(line) ? line : `${line}.`))
    .join(" ")
    .slice(0, 160);
}

export const noteName = ({ title, excerpt }: Pick<NoteSummary, "title" | "excerpt">) =>
  title.trim() || excerpt.slice(0, 60).trim() || "Nota nueva";

export const noteCount = (count: number) => (count === 1 ? "1 nota" : `${count} notas`);

/** "Hoy, 10:20", "Ayer", "30 dic" or, in another year, "30 dic 2025". */
export function whenLabel(moment: string, timeZone: string, now = new Date()): string {
  const date = new Date(moment);
  const day = todayIn(timeZone, date);
  const today = todayIn(timeZone, now);
  if (day === today) {
    const time = new Intl.DateTimeFormat("es-CO", {
      timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).format(date);
    return `Hoy, ${time}`;
  }
  if (day === addDays(today, -1)) return "Ayer";
  return day.slice(0, 4) === today.slice(0, 4) ? formatDayMonth(day) : formatDayMonthYear(day);
}

const lastEditedFirst = (a: NoteRow, b: NoteRow) =>
  Date.parse(b.edited_at) - Date.parse(a.edited_at);
const pinnedFirst = (a: NoteRow, b: NoteRow) =>
  Number(b.pinned) - Number(a.pinned) || lastEditedFirst(a, b);

export const inArea = (area: string) => (note: NoteRow) => (note.area_id ?? NO_AREA) === area;

export const pinnedOf = (notes: readonly NoteRow[]) =>
  notes.filter(({ pinned }) => pinned).sort(lastEditedFirst);
export const recentOf = (notes: readonly NoteRow[]) =>
  notes.filter(({ pinned }) => !pinned).sort(lastEditedFirst);

/** The names of the groups in use in an area: the last semester first, the rest from A to Z. */
export const groupsOf = (notes: readonly NoteRow[]): string[] =>
  [...new Set(notes.flatMap(({ group_name }) => group_name ?? []))].sort((a, b) => {
    const order = a.localeCompare(b, "es", { numeric: true });
    return /\d/.test(a) && /\d/.test(b) ? -order : order;
  });

export interface NoteBlock {
  title: string | null;
  notes: NoteRow[];
}

/** An area as it is read: a card for each group, and what has none at the end. */
export function blocksOf(notes: readonly NoteRow[]): NoteBlock[] {
  const groups = groupsOf(notes);
  return [...groups, null]
    .map((group) => ({
      title: group ?? (groups.length ? "Sin grupo" : null),
      notes: notes.filter(({ group_name }) => group_name === group).sort(pinnedFirst),
    }))
    .filter((block) => block.notes.length > 0);
}

const fold = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** A text in three pieces, around the first place where the query is. */
export function aroundHit(text: string, query: string): [string, string, string] | null {
  const letters = [...text.normalize("NFC")];
  const wanted = fold(query.trim());
  if (!wanted) return null;
  // Letter by letter, so a place in the folded text is a place in this one.
  const folded = letters.map(fold);
  const starts: number[] = [];
  let whole = "";
  folded.forEach((letter, at) => {
    for (let unit = 0; unit < letter.length; unit++) starts.push(at);
    whole += letter;
  });
  const found = whole.indexOf(wanted);
  if (found < 0) return null;
  const from = starts[found];
  const to = starts[found + wanted.length - 1] + 1;
  return [letters.slice(0, from), letters.slice(from, to), letters.slice(to)].map((piece) =>
    piece.join("")) as [string, string, string];
}
