/**
 * Who's at a campaign's table, and what each of them is told. It decides nothing about a socket but whom it belongs
 * to: that was settled when it opened, by the companion.
 */
import type { Aimed, Landed, Struck } from "@dnd/vtt-contract";
import { ownerOf } from "@dnd/vtt-contract";
import { CLOSED, ToRoom, type FromRoom } from "../../vtt/src/shared/live";
import { PING_GAP_MS } from "../../vtt/src/shared/ping";
import type { Ruler } from "../../vtt/src/shared/measure";
import type { RoomStore, Whose } from "./room";

/** A person at the table, as the Worker checked them. Kept with their socket, never sent to anyone. */
export interface Viewer {
  email: string;
  campaign: string;
  dm: boolean;
  /** Their characters in this campaign. */
  characters: string[];
  /** When the companion last said they may be here. */
  checked: number;
  /** The screen the players share, opened by the DM: it sees as they set it, and moves nothing. */
  screen?: true;
  /** The DM's: the scene on their screen. */
  look: string | null;
}
const whose = (v: Viewer): Whose => (v.screen ? "screen" : v.characters);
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
    if (!v.dm) return { type: "table", ...this.store.table(whose(v)), diagonals: this.store.diagonals(), counting: this.store.counting(), ways: this.store.waysOf(whose(v)) };
    const tokens = v.look ? this.store.tokens(v.look) : undefined;
    return { type: "dm", scene: tokens?.ok ? v.look : null, tokens: tokens?.ok ? tokens.value.tokens : [], shown: this.store.shown(), here: this.here(), cover: v.look ? this.store.coverEdition(v.look) : 0, walls: v.look ? this.store.wallsEdition(v.look) : 0, sight: v.look ? this.store.sight(v.look) : { on: false, shared: false, memory: false, ambient: "day" as const }, lights: v.look ? this.store.lightsEdition(v.look) : 0, screen: this.store.screen(), diagonals: this.store.diagonals(), areas: v.look ? this.store.areasEdition(v.look) : 0, ground: v.look ? this.store.groundEdition(v.look) : 0, counting: this.store.counting(), ways: this.store.ways() };
  }
  /** The players here, by their characters' names (one at two screens, once). */
  private here(): string[] {
    const players = new Map(this.seats().flatMap((s) => (s.viewer.dm || s.viewer.screen ? [] : [[s.viewer.email, s.viewer] as const])));
    return [...players.values()].map((v) => this.store.namesOf(v.characters).join(", ") || "A player").sort((a, b) => a.localeCompare(b));
  }
  /** What a player has seen by now, when there's more of it (or they just sat down): before the view that shows it. */
  private seen(s: Seat, always = false) {
    if (s.viewer.dm) return;
    const r = this.store.lookAround(s.viewer.screen ? "the screen" : s.viewer.email, whose(s.viewer));
    this.ground(s, r?.bits, always);
    if (!r) return;
    // Another of the same memory's may have been the one to add to it: each is told what's new to them.
    const key = this.keyOf(s);
    if (!always && this.known.get(key) === r.bits) return;
    this.known.set(key, r.bits);
    this.tell(s, { type: "seen", scene: r.scene, bits: r.bits });
  }
  private readonly grounds = new WeakMap<object, { key: string; any: boolean }>();
  /** How high the ground lies where they know it, when that's news. */
  private ground(s: Seat, bits: string | undefined, always: boolean) {
    const was = always ? undefined : this.grounds.get(this.keyOf(s));
    const g = this.store.seenGround(bits, was?.key);
    if (!g) return;
    this.grounds.set(this.keyOf(s), { key: g.key, any: g.zones.length > 0 });
    // Most scenes have none: then there's nothing to say.
    if (g.zones.length || was?.any) this.tell(s, { type: "ground", scene: g.scene, zones: g.zones });
  }
  /** The combat, when it's news to them. Before the view, so that a token and its turn come together. */
  private fight(s: Seat, view: FromRoom, always = false) {
    const m: FromRoom = view.type !== "table" ? { type: "fight", fight: this.store.fight() } : { type: "order", fight: this.store.seenFight(whose(s.viewer), view.tokens) };
    const text = JSON.stringify(m);
    const key = this.keyOf(s);
    if (!always && this.fights.get(key) === text) return;
    this.fights.set(key, text);
    this.tell(s, m);
  }
  /** What there is to look at beside the map. */
  private readonly papers = new WeakMap<object, string>();
  private handout(s: Seat, always = false) {
    const v = s.viewer;
    const all = v.dm ? this.store.handouts() : this.store.handoutsOf(whose(v));
    const now = this.store.before();
    const m: FromRoom = { type: "handouts", all, showing: now && all.some((h) => h.id === now.id) ? now : null, ...(v.dm ? { folders: this.store.folders() } : {}), ...(v.screen ? {} : { notes: this.store.notes(v.dm ? null : v.email) }) };
    // The DM's writing is saved every few seconds: a player hears only of what's theirs.
    const text = JSON.stringify(m);
    if (!always && this.papers.get(this.keyOf(s)) === text) return;
    this.papers.set(this.keyOf(s), text);
    this.tell(s, m);
  }
  handed() {
    for (const s of this.seats()) this.handout(s);
  }
  private readonly fights = new WeakMap<object, string>();
  /** The combat changed. */
  fought() {
    for (const s of this.seats()) {
      if (s.viewer.screen) this.seen(s);
      const view = this.view(s.viewer);
      this.fight(s, view);
      // Someone else's turn: someone else's eyes, and movement counted from nothing; and a condition may show on a token.
      this.tell(s, view);
    }
  }
  private readonly known = new WeakMap<object, string>();
  private keyOf(s: Seat): object {
    return "socket" in s ? (s.socket as object) : s;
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
    this.handout(s, true);
    this.seen(s, true);
    const view = this.view(s.viewer);
    this.fight(s, view, true);
    this.tell(s, view);
    this.dms();
  }
  /** `gone`: who left; what they were measuring goes with them. */
  left(gone?: Seat) {
    if (gone) this.ruler(gone, null);
    this.dms();
  }
  /** The companion saved a character: the DM's browser asks for it now, not at its next round. */
  asked(landed?: Landed, /** Whom it's of: their players hear that there's something, and nothing more. */ to: readonly string[] = []) {
    for (const s of this.seats()) if (!s.viewer.dm && !s.viewer.screen && to.some((c) => s.viewer.characters.includes(ownerOf(c)))) this.tell(s, { type: "asked" });
    for (const s of this.seats()) if (s.viewer.dm && !s.viewer.screen) this.tell(s, { type: "asked", ...(landed ? { landed } : {}) });
  }
  private readonly casts: string[] = [];
  /** E8: something to be seen on the map, to each as far as they see those in it. */
  struck(s: Struck | { id: string; from: string; kind: "cast" | "heal" | "power"; what: string; spell?: string }) {
    for (const seat of this.seats()) {
      if (s.kind === "save" && "made" in s && s.made && seat.viewer.dm && !seat.viewer.screen) this.tell(seat, { type: "went", from: s.from, what: s.what });
      if ("fire" in s && s.fire && seat.viewer.dm && !seat.viewer.screen) this.tell(seat, { type: "burnt", to: s.to, what: s.what, ...(s.spell ? { spell: s.spell } : {}) });
      const fx = this.store.fxFor(seat.viewer, s);
      if (fx) this.tell(seat, { type: "fx", fx });
    }
  }
  /** To one page of the DM's with a scene open. */
  aimed(what: Aimed) {
    const dm = this.seats().find((o) => o.viewer.dm && !o.viewer.screen && o.viewer.look);
    if (dm) this.tell(dm, { type: "aim", ...what });
  }
  saved() {
    for (const s of this.seats()) if (s.viewer.dm) this.tell(s, { type: "saved" });
  }
  changed() {
    const fighting = !!this.store.fight();
    for (const s of this.seats()) {
      this.seen(s);
      const view = this.view(s.viewer);
      if (fighting) this.fight(s, view);
      this.tell(s, view);
    }
  }
  /** What someone measures, to the others with the same scene before them. */
  private ruler(s: Seat, ruler: Ruler | null) {
    for (const o of this.seats()) if (o !== s && !this.same(o, s) && (!ruler || this.together(o.viewer, s.viewer))) this.tell(o, { type: "ruler", by: this.nameOf(s.viewer), ruler });
  }
  private nameOf(v: Viewer) {
    return v.dm ? "DM" : this.store.namesOf(v.characters).join(", ") || "A player";
  }
  /** The same scene before both. */
  private together(a: Viewer, b: Viewer) {
    const scene = (x: Viewer) => (x.dm ? x.look : this.store.shown());
    return !!scene(a) && scene(a) === scene(b);
  }
  private readonly pinged = new WeakMap<object, number>();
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
        if (v.screen) return;
        if (!this.store.mayMove(v, m.token)) return;
        for (const o of this.seats()) if (o !== s && !this.same(o, s) && this.store.sees(o.viewer, m.token, m)) this.tell(o, { type: "drag", token: m.token, x: m.x, y: m.y });
        return;
      }
      case "move":
        // Not theirs to move (any more): shown where it is.
        if (this.store.mayMove(v, m.token) && this.store.changeToken(m.token, { x: m.x, y: m.y }).ok) return this.changed();
        return this.tell(s, this.view(v));
      case "height":
        if (this.store.mayMove(v, m.token) && this.store.changeToken(m.token, { height: m.height }).ok) return this.changed();
        return this.tell(s, this.view(v));
      case "way":
        if (!v.screen && this.store.mayMove(v, m.token) && this.store.way(m.token, m.act)) return this.changed();
        return this.tell(s, this.view(v));
      case "use": {
        const character = v.dm || v.screen ? undefined : this.store.characterOf(v, m.token);
        if (!character) return;
        // One page of the DM's, or it would be written twice.
        const dm = this.seats().find((o) => o.viewer.dm && o.viewer.look);
        return dm ? this.tell(dm, { type: "use", character, kind: m.kind, used: m.used }) : this.tell(s, { type: "alone" });
      }
      case "offer":
        // To its player's pages, and nobody else's.
        if (v.dm) for (const o of this.seats()) if (!o.viewer.dm && !o.viewer.screen && o.viewer.characters.includes(m.to)) this.tell(o, { type: "offers", of: m.to, offers: m.offers });
        return;
      case "put": {
        if (v.dm || v.screen || !v.characters.includes(m.of)) return;
        const dm = this.seats().find((o) => o.viewer.dm && o.viewer.look);
        return dm ? this.tell(dm, { type: "put", of: m.of, key: m.key, at: m.at }) : this.tell(s, { type: "alone" });
      }
      case "door": {
        const r = v.dm || v.screen ? undefined : this.store.tryDoor(v.characters, m.door, m.open);
        if (r === "done") return this.changed();
        return this.tell(s, r === "locked" ? { type: "locked" } : this.view(v));
      }
      case "ruler":
        return v.screen ? undefined : this.ruler(s, m.ruler);
      case "ping": {
        if (v.screen || t - (this.pinged.get(key) ?? -Infinity) < PING_GAP_MS) return;
        this.pinged.set(key, t);
        const ping: FromRoom = { type: "ping", by: this.nameOf(v), x: m.x, y: m.y, ...(m.focus && v.dm ? { focus: true } : {}) };
        for (const o of this.seats()) if (o !== s && !this.same(o, s) && this.together(o.viewer, v)) this.tell(o, ping);
        return;
      }
      case "eyes":
        if (!v.screen) return;
        this.store.pick(m.of);
        return this.changed();
      case "look":
        if (!v.dm) return;
        s.keep({ ...v, look: m.scene });
        return this.tell(s, this.view(s.viewer));
      case "cast":
        // Two pages of the DM's tell of the same one.
        if (!v.dm || this.casts.includes(m.id)) return;
        this.casts.push(m.id);
        if (this.casts.length > 60) this.casts.shift();
        return this.struck({ id: m.id, from: m.character, kind: m.spell ? "cast" : m.act ? "power" : "heal", what: m.spell ?? m.act ?? "", ...(m.spell ? { spell: m.spell } : {}) });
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
      const other = ok.characters.join() !== s.viewer.characters.join();
      s.keep({ ...s.viewer, characters: ok.characters, checked: this.now() });
      if (other) this.handout(s);
    } catch {
      // The companion can't be asked just now: no reason to throw anyone out in the middle of a fight. Asked again
      // with the next message; past STALE_MS the socket closes all the same.
    }
    return true;
  }
}
