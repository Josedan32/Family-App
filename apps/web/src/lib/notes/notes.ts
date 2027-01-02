import {
  IconAtom, IconBookOpen, IconBriefcase, IconCalculator, IconCamera, IconCloud, IconDatabase,
  IconDumbbell, IconFlask, IconForkKnife, IconGameController, IconGlobe, IconGraduationCap,
  IconHeart, IconLaptop, IconLightbulb, IconMap, IconMusicNotes, IconNote, IconPage, IconPopcorn,
  IconSparkle, IconStar, IconUser, type IconComponent,
} from "@/components/ui/Icons";
import type { components } from "@/lib/api/generated/schema";
import { addDays, formatDayMonth, formatDayMonthYear, todayIn } from "@/lib/dates";

export type Area = components["schemas"]["AreaResponse"];
export type Note = components["schemas"]["NoteResponse"];
export type NoteSummary = components["schemas"]["NoteSummaryResponse"];
export type TreeChange = components["schemas"]["NoteTreeChangeResponse"];
export type TrashedNote = components["schemas"]["TrashedNoteResponse"];
export type Written = Pick<Note, "title" | "icon" | "content">;
export type Place = Pick<Note, "parent_id" | "area_id">;

/** A page as the screen lists it. */
export type NoteRow = NoteSummary & { unsaved?: boolean };

export const TITLE_MAX = 200;
/** In the tree, the pages that are in no area. */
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

export const PAGE_ICONS: typeof AREA_ICONS = {
  page: { label: "Página", Icon: IconPage },
  note: { label: "Nota", Icon: IconNote },
  ...AREA_ICONS,
  games: { label: "Juegos", Icon: IconGameController },
  cloud: { label: "Nube", Icon: IconCloud },
  database: { label: "Base de datos", Icon: IconDatabase },
  globe: { label: "Mundo", Icon: IconGlobe },
  calculator: { label: "Calculadora", Icon: IconCalculator },
  flask: { label: "Laboratorio", Icon: IconFlask },
  atom: { label: "Átomo", Icon: IconAtom },
  camera: { label: "Cámara", Icon: IconCamera },
  lightbulb: { label: "Idea", Icon: IconLightbulb },
  star: { label: "Estrella", Icon: IconStar },
};
export const EMOJI = ["📘", "📁", "🏠", "🌍", "🎬", "✈️", "🍳", "💡", "🎁", "🚀", "🧠", "🎮"];

/** One emoji, which is the other thing an icon can be. */
export const isEmoji = (text: string) =>
  text.length <= 30 && /^(?=.*\p{Extended_Pictographic})[\p{So}\p{Sk}\p{Mn}\p{Cf}]+$/u.test(text);

export const isIcon = (text: string) =>
  (text.length <= 30 && /^[a-z][a-z0-9-]*$/.test(text)) || isEmoji(text);

export const areaIcon = (area: Area | undefined): IconComponent =>
  area ? (AREA_ICONS[area.icon] ?? AREA_ICONS[FIRST_ICON]).Icon : IconNote;

export const noteName = ({ title }: Pick<Note, "title">) => title.trim() || "Sin título";

export const pageCount = (count: number) => (count === 1 ? "1 página" : `${count} páginas`);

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

/** The pages by where they are, in the order the API gives them. */
export class NoteTree {
  private rows = new Map<string, NoteRow>();
  private children = new Map<string, NoteRow[]>();

  constructor(readonly notes: readonly NoteRow[]) {
    for (const note of notes) this.rows.set(note.id, note);
    for (const note of notes) {
      const key = note.parent_id && this.rows.has(note.parent_id) ? note.parent_id : topOf(note.area_id);
      const level = this.children.get(key);
      if (level) level.push(note);
      else this.children.set(key, [note]);
    }
  }

  get = (id: string | null | undefined) => (id ? this.rows.get(id) : undefined);
  inside = (id: string): NoteRow[] => this.children.get(id) ?? [];
  /** At the top of an area, or of none. */
  top = (area: string | null): NoteRow[] => this.children.get(topOf(area)) ?? [];
  siblings = (note: NoteRow) => (this.get(note.parent_id) ? this.inside(note.parent_id!) : this.top(note.area_id));

  /** The pages it is in, from the top. */
  above(id: string | null): NoteRow[] {
    const found: NoteRow[] = [];
    for (let one = this.get(this.get(id)?.parent_id); one && !found.includes(one); one = this.get(one.parent_id)) {
      found.unshift(one);
    }
    return found;
  }

  /** All that is inside, at any depth. */
  below(id: string): NoteRow[] {
    return this.inside(id).flatMap((one) => [one, ...this.below(one.id)]);
  }

  /** "Universidad / Semestre 5" */
  path(note: NoteRow, areas: readonly Area[]): string {
    const area = areas.find(({ id }) => id === note.area_id)?.name;
    return [area, ...this.above(note.id).map(noteName)].filter(Boolean).join(" / ") || "Sin área";
  }
}
const topOf = (area: string | null) => `area:${area ?? NO_AREA}`;

export const fold = (text: string) =>
  text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** The ones with that in the title, first those that begin with it. */
export function named<T extends Pick<Note, "title">>(notes: readonly T[], query: string): T[] {
  const wanted = fold(query.trim());
  return notes
    .map((note) => ({ note, at: fold(noteName(note)).indexOf(wanted) }))
    .filter(({ at }) => at >= 0)
    .sort((a, b) => Number(a.at > 0) - Number(b.at > 0))
    .map(({ note }) => note);
}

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
