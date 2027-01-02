import { ApiError } from "@/lib/api/errors";

import { emptyDoc, isSame, pagesIn, withoutPages, withPages, type Doc } from "./document";
import type { Note, Place, Written } from "./notes";

/** How long after the last letter it is saved. */
export const WAIT_MS = 1_000;

/** `idle`: nothing to save. `changed`: another screen saved it, and someone has to choose. */
export type SaveState = "idle" | "saving" | "saved" | "failed" | "changed";

/** The API of one page. */
export interface NoteWire {
  create: (fields: { id: string } & Written & Place, leaving: boolean) => Promise<Note>;
  write: (
    id: string, fields: Partial<Written> & { edited_at: string }, leaving: boolean,
  ) => Promise<Note>;
  read: (id: string) => Promise<Note>;
  /** Which of these blocks are of a page that is no longer inside. */
  strays: (id: string, pages: string[]) => Promise<string[]>;
}

/** What is on the screen, and how to change it without drawing it again. */
export interface Screen {
  read: () => Written;
  /** Takes away some blocks of pages, and puts others where `like` has them. */
  movePages: (gone: string[], added: string[], like: Doc) => void;
}

const isType = (error: unknown, type: string) => error instanceof ApiError && error.type === type;
const same = (one: Written, other: Written) =>
  one.title === other.title && one.icon === other.icon && isSame(one.content, other.content);
const writtenIn = ({ title, icon, content }: Written): Written => ({ title, icon, content });
/** Without the blocks of its pages, which also change from the tree. */
const bare = ({ title, icon, content }: Written): Written => ({
  title, icon, content: withoutPages(content, pagesIn(content)),
});
const missing = (from: Doc, all: Doc) => {
  const there = new Set(pagesIn(from));
  return pagesIn(all).filter((id) => !there.has(id));
};

/**
 * A page being written: what is on the screen against what the API has. It
 * saves itself, one request at a time, and outlives the screen that shows it
 * until everything is saved.
 */
export class NoteDraft {
  state: SaveState = "idle";
  /** Where it was created. After that, the tree knows. */
  placed: Place;
  /** What the other screen saved, while `changed`. Null when it deleted the page. */
  other: Note | null = null;
  /** Goes up when what is on the screen has to be drawn again from `written`. */
  version = 0;

  /** As the API has it. Null until it is created. */
  private note: Note | null;
  /** The saved text in the words of the editor, which may write the same another way. */
  private canonical: Doc;
  private held: Written;
  private screen: Screen | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private busy: Promise<unknown> | null = null;
  private holds = 0;
  private again = false;
  private closed = false;
  private edits = 0;
  /** Sent without an answer: any of them may have been saved. */
  private unanswered: Written[] = [];
  private waiting: (() => void)[] = [];

  constructor(
    readonly id: string,
    note: Note | null,
    place: Place,
    private wire: NoteWire,
    private tell: (draft: NoteDraft, saved?: Note) => void,
    first: Written = { title: "", icon: null, content: emptyDoc() },
  ) {
    this.note = note;
    this.placed = place;
    this.held = writtenIn(note ?? first);
    this.canonical = this.held.content;
  }

  get exists() {
    return this.note !== null;
  }
  get onScreen() {
    return this.screen !== null;
  }
  /** Something would be lost by closing the page now. */
  get unsaved() {
    return this.state === "saving" || this.state === "failed" || this.state === "changed";
  }
  get written(): Written {
    return this.screen ? this.screen.read() : this.held;
  }
  /** Pages whose block was taken away here, and the API does not know yet. */
  get takenAway(): string[] {
    return this.note && this.unsaved ? missing(this.written.content, this.note.content) : [];
  }

  private set(state: SaveState, saved?: Note) {
    this.state = state;
    if (state === "failed") this.answer();
    this.tell(this, saved);
  }

  private answer() {
    for (const tell of this.waiting.splice(0)) tell();
  }

  /** The screen that shows it, which knows what is written. */
  attach(screen: Screen) {
    this.screen = screen;
  }

  /** That screen is gone: what it had is kept, and saved. */
  detach(screen: Screen) {
    if (this.screen !== screen) return;
    this.held = screen.read();
    this.screen = null;
    void this.flush();
    this.tell(this);
  }

  /** The editor opened `source` and would write it back as `canonical`. */
  opened(source: Doc, canonical: Doc) {
    if (source === this.note?.content) this.canonical = canonical;
  }

  /** A page is there from the start, even with nothing written. */
  create() {
    if (this.note || this.state !== "idle") return;
    this.set("saving");
    void this.flush();
  }

  /** Waits until the API has it, and says whether it does. */
  created(): Promise<boolean> {
    if (this.note || this.closed) return Promise.resolve(this.exists);
    return new Promise((resolve) => {
      this.waiting.push(() => resolve(this.exists));
      if (!this.busy) void this.flush();
    });
  }

  /** Something was typed. */
  touch() {
    if (this.state === "changed" || this.closed) return;
    this.edits++;
    clearTimeout(this.timer);
    if (this.state !== "saving") this.set("saving");
    this.timer = setTimeout(() => void this.flush(), WAIT_MS);
  }

  /** Saves now what is waiting to be saved. */
  async flush(leaving = false): Promise<void> {
    clearTimeout(this.timer);
    if (this.closed || (this.state !== "saving" && this.state !== "failed")) return;
    if (this.busy || this.holds) {
      this.again = true;
      return;
    }
    const turn = this.save(leaving);
    this.busy = turn;
    try {
      await turn;
    } finally {
      this.busy = null;
      this.resume();
    }
  }

  private resume() {
    if (!this.again || this.holds || this.busy) return;
    this.again = false;
    void this.flush();
  }

  /** Saves what is waiting, and says whether the API has all of it. */
  async settled(): Promise<boolean> {
    if (!this.busy) void this.flush();
    while (this.busy) await this.busy.catch(() => undefined);
    return !this.unsaved;
  }

  /** Nothing is sent until it is let go: two at once would take each other for another screen. */
  async hold(): Promise<() => void> {
    this.holds++;
    while (this.busy) await this.busy.catch(() => undefined);
    return () => {
      this.holds--;
      this.resume();
    };
  }

  /** It was deleted here: nothing of it is sent again. */
  close() {
    this.closed = true;
    this.state = "idle";
    clearTimeout(this.timer);
    this.answer();
  }

  private pending(now: Written): Partial<Written> {
    if (!this.note) return now;
    return {
      ...(now.title !== this.note.title && { title: now.title }),
      ...(now.icon !== this.note.icon && { icon: now.icon }),
      ...(!isSame(now.content, this.canonical) && { content: now.content }),
    };
  }

  private accept(saved: Note) {
    if (!isSame(saved.content, this.note?.content)) this.canonical = saved.content;
    this.note = saved;
    this.unanswered = [];
    this.answer();
  }

  private async save(leaving = false): Promise<void> {
    const now = this.written;
    const edits = this.edits;
    const fields = this.pending(now);
    if (this.note && !Object.keys(fields).length) return this.set("saved");

    if (this.state !== "saving") this.set("saving");
    const { note } = this;
    // The pages inside it can only be created once this one is.
    const first = note || !pagesIn(now.content).length ? now : { ...now, content: emptyDoc() };
    const sent = { ...first, content: note && !fields.content ? note.content : first.content };
    try {
      const saved = note
        ? await this.wire.write(this.id, { ...fields, edited_at: note.edited_at }, leaving)
        : await this.wire.create({ id: this.id, ...first, ...this.placed }, leaving);
      this.accept(saved);
      // It was created without its pages, or by a request whose answer never came.
      if (Object.keys(this.pending(now)).length) {
        this.tell(this, saved);
        return await this.save(leaving);
      }
      this.set(edits === this.edits ? "saved" : "saving", saved);
    } catch (error) {
      if (isType(error, "note_changed")) return this.compare(now);
      if (isType(error, "page_not_inside") && note) return this.dropStrays(now);
      if (isType(error, "not_found")) {
        if (note) return this.ask(null);
        if (this.placed.area_id || this.placed.parent_id) {
          // Where it was going was deleted meanwhile. The page matters more.
          this.placed = { ...this.placed, area_id: null, parent_id: null };
          return this.save(leaving);
        }
      }
      if (!(error instanceof ApiError) || error.status >= 500) this.unanswered.push(sent);
      this.set("failed");
    }
  }

  /** A page that is inside another one by now, or in none, cannot keep its block here. */
  private async dropStrays(now: Written): Promise<void> {
    const strays = await this.wire.strays(this.id, pagesIn(now.content)).catch(() => []);
    if (!strays.length) return this.set("failed");
    this.movePages(strays, [], now.content);
    return this.save();
  }

  /** The API has another version. It may be this one, saved without an answer. */
  private async compare(now: Written): Promise<void> {
    let other: Note;
    try {
      other = await this.wire.read(this.id);
    } catch (error) {
      return isType(error, "not_found") ? this.ask(null) : this.set("failed");
    }
    if (![now, ...this.unanswered].some((mine) => same(mine, other))) {
      if (!this.note || !same(bare(other), bare(this.note))) return this.ask(other);
      // Nobody wrote on it: a page was created, moved or deleted in the tree.
      this.rebase(other);
      return this.save();
    }
    this.accept(other);
    this.tell(this, other);
    return this.save();
  }

  private ask(other: Note | null) {
    clearTimeout(this.timer);
    this.other = other;
    this.set("changed");
  }

  private movePages(gone: string[], added: string[], like: Doc) {
    if (!gone.length && !added.length) return;
    if (this.screen) this.screen.movePages(gone, added, like);
    else {
      const content = withPages(withoutPages(this.held.content, gone), added, like);
      this.held = { ...this.held, content };
    }
  }

  /** The tree changed which pages are in it, and only that: what is written here stays. */
  rebase(saved: Note) {
    if (!this.note) return;
    const before = this.note.content;
    const clean = !this.unsaved;
    this.movePages(missing(saved.content, before), missing(before, saved.content), saved.content);
    this.note = saved;
    this.canonical = clean ? this.written.content : saved.content;
    if (clean) this.tell(this);
    else this.touch();
  }

  /** What is written here takes the place of the other version. */
  keepMine() {
    if (this.state !== "changed" || !this.other) return;
    const { other } = this;
    // The pages that were created inside it over there are not thrown away.
    this.movePages([], missing(this.note?.content ?? emptyDoc(), other.content), other.content);
    this.accept(other);
    this.other = null;
    this.set("saving");
    void this.flush();
  }

  /** The other version takes the place of what is written here. */
  takeOther() {
    if (this.state !== "changed" || !this.other) return;
    const { other } = this;
    this.other = null;
    this.show(other);
    this.set("saved", other);
  }

  /** The API has a newer one, and nothing was written here since. */
  adopt(note: Note) {
    if (this.unsaved || this.busy || this.holds || this.closed) return;
    if (!this.note || Date.parse(note.edited_at) <= Date.parse(this.note.edited_at)) return;
    this.show(note);
    this.tell(this);
  }

  private show(note: Note) {
    this.accept(note);
    this.canonical = note.content;
    this.held = writtenIn(note);
    // Still on the screen, which reads this until it is drawn again.
    if (this.screen) this.screen = { read: () => this.held, movePages: () => undefined };
    this.version++;
  }
}
