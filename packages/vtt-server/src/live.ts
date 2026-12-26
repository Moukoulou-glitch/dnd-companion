/**
 * Who's at a campaign's table, and what each of them is told. It decides nothing about a socket but whom it belongs
 * to: that was settled when it opened, by the companion.
 */
import { CLOSED, ToRoom, type FromRoom } from "../../vtt/src/shared/live";
import type { RoomStore } from "./room";

/** A person at the table, as the Worker checked them. Kept with their socket, never sent to anyone. */
export interface Viewer {
  email: string;
  campaign: string;
  dm: boolean;
  /** Their characters in this campaign. */
  characters: string[];
  /** When the companion last said they may be here. */
  checked: number;
  /** The DM's: the scene on their screen. */
  look: string | null;
}
export interface Seat {
  viewer: Viewer;
  keep(v: Viewer): void;
  send(text: string): void;
  close(code: number, why: string): void;
}
/** Whether someone may still be here, and their characters (none: no). Throws when the companion doesn't answer. */
export type Check = (v: Viewer) => Promise<{ characters: string[]; names: Record<string, string> } | undefined>;

const RECHECK_MS = 5 * 60_000;
/** Past this without a new yes, nothing more is sent. */
const STALE_MS = 12 * 60_000;
const MESSAGE_MAX = 60_000;
/** So many messages at once, and so many a second after that. */
const BURST = 90;
const A_SECOND = 30;

export class Live {
  private readonly spent = new WeakMap<object, { left: number; at: number }>();
  constructor(
    private readonly store: RoomStore,
    private readonly seats: () => Seat[],
    private readonly check: Check,
    private readonly now: () => number = () => Date.now(),
  ) {}

  private view(v: Viewer): FromRoom {
    if (!v.dm) return { type: "table", ...this.store.table(v.characters) };
    const tokens = v.look ? this.store.tokens(v.look) : undefined;
    return { type: "dm", scene: tokens?.ok ? v.look : null, tokens: tokens?.ok ? tokens.value.tokens : [], shown: this.store.shown(), here: this.here(), cover: v.look ? this.store.coverEdition(v.look) : 0, walls: v.look ? this.store.wallsEdition(v.look) : 0 };
  }
  /** The players here, by their characters' names (one at two screens, once). */
  private here(): string[] {
    const players = new Map(this.seats().flatMap((s) => (s.viewer.dm ? [] : [[s.viewer.email, s.viewer] as const])));
    return [...players.values()].map((v) => this.store.namesOf(v.characters).join(", ") || "A player").sort((a, b) => a.localeCompare(b));
  }
  private tell(s: Seat, m: FromRoom) {
    if (this.now() - s.viewer.checked > STALE_MS) return s.close(CLOSED.checkAgain, "Check again");
    try {
      s.send(JSON.stringify(m));
    } catch {
      /* closing: it comes back with a whole new view */
    }
  }

  /** Someone sat down, or something changed: everyone's view, as it is for them now. */
  joined(s: Seat) {
    this.tell(s, this.view(s.viewer));
    this.dms();
  }
  left() {
    this.dms();
  }
  /** The companion saved a character: the DM's browser asks for it now, not at its next round. */
  saved() {
    for (const s of this.seats()) if (s.viewer.dm) this.tell(s, { type: "saved" });
  }
  changed() {
    for (const s of this.seats()) this.tell(s, this.view(s.viewer));
  }
  private dms() {
    for (const s of this.seats()) if (s.viewer.dm) this.tell(s, this.view(s.viewer));
  }

  async said(s: Seat, key: object, text: string): Promise<void> {
    const t = this.now();
    const was = this.spent.get(key) ?? { left: BURST, at: t };
    const left = Math.min(BURST, was.left + ((t - was.at) / 1000) * A_SECOND) - 1;
    this.spent.set(key, { left, at: t });
    if (left < 0 || text.length > MESSAGE_MAX) return s.close(CLOSED.tooMany, "Too much at once");
    let m: ToRoom;
    try {
      m = ToRoom.parse(JSON.parse(text));
    } catch {
      return s.close(CLOSED.reload, "Not understood");
    }
    if (t - s.viewer.checked > RECHECK_MS && !(await this.again(s))) return;
    const v = s.viewer;
    switch (m.type) {
      case "here":
        return;
      case "drag": {
        if (!this.store.mayMove(v, m.token)) return;
        for (const o of this.seats()) if (o !== s && !this.same(o, s) && this.store.sees(o.viewer, m.token, m)) this.tell(o, { type: "drag", token: m.token, x: m.x, y: m.y });
        return;
      }
      case "move":
        // Not theirs to move (any more): shown where it is.
        if (this.store.mayMove(v, m.token) && this.store.changeToken(m.token, { x: m.x, y: m.y }).ok) return this.changed();
        return this.tell(s, this.view(v));
      case "look":
        if (!v.dm) return;
        s.keep({ ...v, look: m.scene });
        return this.tell(s, this.view(s.viewer));
      case "numbers":
        if (v.dm && this.store.setVitals(m.of)) this.changed();
    }
  }
  /** Two handles to one socket. */
  private same(a: Seat, b: Seat) {
    return "socket" in a && "socket" in b && a.socket === b.socket;
  }
  private async again(s: Seat): Promise<boolean> {
    try {
      const ok = await this.check(s.viewer);
      if (!ok) {
        s.close(CLOSED.noAccess, "Not at this table");
        return false;
      }
      this.store.setNames(ok.names);
      s.keep({ ...s.viewer, characters: ok.characters, checked: this.now() });
    } catch {
      // The companion can't be asked just now: no reason to throw anyone out in the middle of a fight. Asked again
      // with the next message; past STALE_MS the socket closes all the same.
    }
    return true;
  }
}
