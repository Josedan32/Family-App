import { ApiError } from "@/lib/api/errors";

import { isBlank, type Note, type Place, type Written } from "./notes";

/** How long after the last letter it is saved. */
export const WAIT_MS = 1_000;

/**
 * `idle`: nothing to save yet. `changed`: another screen saved it, and someone
 * has to choose. `empty`: nothing is left of it, and the API keeps no such note.
 */
export type SaveState = "idle" | "saving" | "saved" | "failed" | "changed" | "empty";

/** The API of one note. */
export interface NoteWire {
  create: (fields: { id: string } & Written & Place, leaving: boolean) => Promise<Note>;
  write: (
    id: string, fields: Partial<Written> & { edited_at: string }, leaving: boolean,
  ) => Promise<Note>;
  place: (id: string, fields: Partial<Place>) => Promise<Note>;
  read: (id: string) => Promise<Note>;
}

const isType = (error: unknown, type: string) => error instanceof ApiError && error.type === type;
/** Only where it is kept, even if it comes with a whole note. */
const placeOf = ({ area_id, group_name, pinned }: Place): Place => ({ area_id, group_name, pinned });
const same = (one: Written, other: Written) =>
  one.title === other.title && one.body === other.body;

/**
 * A note being written: what is on the screen against what the API has. It
 * saves itself, one request at a time, and outlives the screen that shows it
 * until everything is saved.
 */
export class NoteDraft {
  state: SaveState = "idle";
  placed: Place;
  /** What the other screen saved, while `changed`. Null when it deleted the note. */
  other: Note | null = null;
  /** Goes up when what is on the screen has to be drawn again from `written`. */
  version = 0;

  /** As the API has it. Null until the first letter is saved. */
  private note: Note | null;
  /** The saved text in the words of the editor, which may write the same another way. */
  private canonical: string;
  private held: Written;
  private reader: (() => Written) | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private busy: Promise<unknown> | null = null;
  private again = false;
  private tried = false;
  private edits = 0;
  /** Sent without an answer: any of them may have been saved. */
  private unanswered: Written[] = [];

  constructor(
    readonly id: string,
    note: Note | null,
    place: Place,
    private wire: NoteWire,
    private tell: (draft: NoteDraft, saved?: Note) => void,
    first: Written = { title: "", body: "" },
  ) {
    this.note = note;
    this.placed = placeOf(note ?? place);
    this.held = note ?? first;
    this.canonical = this.held.body;
  }

  get exists() {
    return this.note !== null;
  }
  get onScreen() {
    return this.reader !== null;
  }
  /** Something would be lost by closing the page now. */
  get unsaved() {
    return this.state === "saving" || this.state === "failed" || this.state === "changed";
  }
  get written(): Written {
    return this.reader ? this.reader() : this.held;
  }
  get editedAt() {
    return this.note?.edited_at ?? null;
  }

  private set(state: SaveState, saved?: Note) {
    this.state = state;
    this.tell(this, saved);
  }

  /** The screen that shows it, which knows what is written. */
  attach(reader: () => Written) {
    this.reader = reader;
  }

  /** That screen is gone: what it had is kept, and saved. */
  detach(reader: () => Written) {
    if (this.reader !== reader) return;
    this.held = reader();
    this.reader = null;
    void this.flush();
    this.tell(this);
  }

  /** The editor opened `source` and would write it back as `canonical`. */
  opened(source: string, canonical: string) {
    if (source === this.note?.body) this.canonical = canonical;
  }

  /** Something was typed. */
  touch() {
    if (this.state === "changed") return;
    this.edits++;
    clearTimeout(this.timer);
    if (!this.note && !this.busy && isBlank(this.written)) {
      this.set("idle");
      return;
    }
    if (this.state !== "saving") this.set("saving");
    // The first letter creates it. After that, each pause saves it.
    if (!this.note && !this.tried) void this.flush();
    else this.timer = setTimeout(() => void this.flush(), WAIT_MS);
  }

  /** Saves now what is waiting to be saved. */
  async flush(leaving = false): Promise<void> {
    clearTimeout(this.timer);
    if (this.state !== "saving" && this.state !== "failed") return;
    if (this.busy) {
      this.again = true;
      return;
    }
    await this.run(() => this.save(leaving));
  }

  /** One request at a time: two at once would take each other for another screen. */
  private async run(job: () => Promise<void>) {
    const turn = job();
    this.busy = turn;
    try {
      await turn;
    } finally {
      this.busy = null;
      if (this.again) {
        this.again = false;
        void this.flush();
      }
    }
  }

  private pending(now: Written): Partial<Written> {
    if (!this.note) return now;
    return {
      ...(now.title !== this.note.title && { title: now.title }),
      ...(now.body !== this.canonical && { body: now.body }),
    };
  }

  private accept(saved: Note) {
    if (saved.body !== this.note?.body) this.canonical = saved.body;
    this.note = saved;
    this.unanswered = [];
  }

  private async save(leaving = false): Promise<void> {
    const now = this.written;
    const edits = this.edits;
    if (isBlank(now)) return this.set(this.note ? "empty" : "idle");
    const fields = this.pending(now);
    if (this.note && !Object.keys(fields).length) return this.set("saved");

    if (this.state !== "saving") this.set("saving");
    this.tried = true;
    const { note } = this;
    const sent = { title: now.title, body: fields.body ?? note?.body ?? now.body };
    try {
      const saved = note
        ? await this.wire.write(this.id, { ...fields, edited_at: note.edited_at }, leaving)
        : await this.wire.create({ id: this.id, ...now, ...this.placed }, leaving);
      this.accept(saved);
      // It had been created by a request whose answer never came.
      if (!same(saved, sent)) return await this.save(leaving);
      this.set(edits === this.edits ? "saved" : "saving", saved);
    } catch (error) {
      if (isType(error, "note_changed")) return this.compare(now);
      if (isType(error, "not_found")) {
        if (note) return this.ask(null);
        if (this.placed.area_id) {
          // Its area was deleted meanwhile. The note matters more.
          this.placed = { ...this.placed, area_id: null, group_name: null };
          return this.save(leaving);
        }
      }
      if (!(error instanceof ApiError) || error.status >= 500) this.unanswered.push(sent);
      this.set("failed");
    }
  }

  /** The API has another version. It may be this one, saved without an answer. */
  private async compare(now: Written): Promise<void> {
    let other: Note;
    try {
      other = await this.wire.read(this.id);
    } catch (error) {
      return isType(error, "not_found") ? this.ask(null) : this.set("failed");
    }
    if (![now, ...this.unanswered].some((mine) => same(mine, other))) return this.ask(other);
    this.accept(other);
    this.tell(this, other);
    return this.save();
  }

  private ask(other: Note | null) {
    clearTimeout(this.timer);
    this.other = other;
    this.set("changed");
  }

  /** What is written here takes the place of the other version. */
  keepMine() {
    if (this.state !== "changed" || !this.other) return;
    this.accept(this.other);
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
    if (this.unsaved || this.busy || this.state === "empty") return;
    if (!this.note || Date.parse(note.edited_at) <= Date.parse(this.note.edited_at)) return;
    this.placed = placeOf(note);
    this.show(note);
    this.tell(this);
  }

  private show(note: Note) {
    this.accept(note);
    this.canonical = note.body;
    this.held = note;
    // Still on the screen, which reads this until it is drawn again.
    this.reader = () => note;
    this.version++;
  }

  /** Moves or pins it. It is not editing: nobody is asked about versions. */
  async place(fields: Partial<Place>): Promise<void> {
    const before = this.placed;
    this.placed = { ...before, ...fields };
    this.tell(this);
    while (this.busy) await this.busy.catch(() => undefined);
    // Without a note yet, it goes along with the first letter.
    if (!this.note) return;
    try {
      await this.run(async () => {
        const saved = await this.wire.place(this.id, fields);
        this.tell(this, { ...saved, title: this.note!.title, body: this.note!.body });
      });
    } catch (error) {
      this.placed = before;
      this.tell(this);
      throw error;
    }
  }

  /** Once whatever is on its way has arrived. */
  async settled(): Promise<void> {
    while (this.busy) await this.busy.catch(() => undefined);
  }
}
