import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { besideRef, dmName, isOf, isThing, ownerOf, type Fight } from "@dnd/vtt-contract";
import { api } from "./api";
import { covers, lying, touched, type Area, type Bearer } from "./shared/areas";
import type { Standing } from "./shared/auras";
import { bare } from "./shared/casts";
import { burningPart, burnsFor } from "./shared/fire";
import { acts, along, entered, lands, nearest, roll, save, saveMode, type Rule, type SaveAbility, type Spot } from "./shared/hazards";
import type { CreatureFacts, Numbers } from "./shared/numbers";
import type { Shown } from "./TokenLayer";
import type { Changes, Target } from "./useChanges";
import type { Things } from "./useThings";
import { asError } from "./useLoaded";

/** One that isn't dealt with is forgotten after so long. */
const KEPT_MS = 10 * 60_000;
/** What came of one stays to be read. */
const SAID_MS = 20_000;
const LOOK_MS = 2500;
/** An area by itself, or a spell's that goes with whoever keeps it up. */
type Acting = Omit<Area, "color"> & { rule: Rule };
export type How = "enter" | "start" | "end" | "trap";
export interface Caught {
  id: string;
  area: Acting;
  name: string;
  how: How;
  token: string;
  who: string;
  /** Its damage, thrown once for all it catches at a time. */
  hurt?: { total: number; text: string } | undefined;
  /** `trap`: it waits for the DM to set it off. `open`: somebody has to say how the save went. `asked`: the player is. */
  is: "trap" | "open" | "asked" | "done";
  /** A player's character: they can be asked. */
  player: boolean;
  /** What's known of its save here (none: its bonus isn't). */
  bonus?: number | undefined;
  ask?: { id: string; until: number } | undefined;
  /** How it went, or why it wasn't asked. */
  said?: string | undefined;
  /** What it resists of this, in its stat block's words. */
  hint?: string | undefined;
  since: number;
}
export interface Hazards {
  caught: Caught[];
  /** A trap someone has just noticed. */
  found: { id: string; several: boolean; who: string; name: string; area: string }[];
  /** The DM's dice (or the app's) for one, or for all that wait. */
  throw(ids: string[]): void;
  settle(id: string, success: boolean | undefined): void;
  ask(id: string): void;
  /** No longer waiting for the player. */
  take(id: string): void;
  spring(id: string): void;
  show(area: string): void;
  drop(id?: string): void;
}
/** The character who keeps its spell up (none: a monster, or nobody). */
const whoKeeps = (a: Pick<Area, "by">) => ((who) => (who && !who.startsWith("m:") ? who : undefined))(a.by?.split(" ")[0]);
const uuid = () => crypto.randomUUID();
/** A monster or a summoned creature at 0 hit points is out of it; a character isn't. */
const standing = (t: Shown) => (t.fighter?.hp ?? 1) > 0 && !(t.numbers?.of && t.numbers.hp <= 0);
const sideOf = (t: Shown) => (t.character ? "heroes" : t.fighter ? "foes" : undefined);

/**
 * E7: watches those on the map come into areas that act, and start and end their turns there; and traps, to be noticed.
 * The DM's page does it, one tab of it: two would each ask.
 */
export function useHazards(o: {
  campaign: string;
  scene: string;
  ready: boolean;
  tokens: Shown[];
  things: Things<Area>;
  carried: readonly Standing[];
  fight: Fight | null;
  cell: number;
  /** The ground's height at a place, for one so big. */
  land: (x: number, y: number, size: number) => number;
  sees: ((from: { x: number; y: number }) => (p: { x: number; y: number }) => boolean) | undefined;
  blocks: Record<string, CreatureFacts>;
  changes: Changes;
  numbers: ReadonlyMap<string, Numbers | "unread">;
  /** What a paladin beside it adds to its saves. */
  guard?: (token: string) => { bonus: number; name: string } | undefined;
  /** Whose turn has just ended, by their tokens. */
  ended?: (tokens: Shown[]) => void;
}): Hazards & { heard(): void } {
  const [caught, setCaught] = useState<Caught[]>([]);
  const [found, setFound] = useState<Hazards["found"]>([]);
  const at = useRef(o);
  at.current = o;
  const now = useRef(caught);
  now.current = caught;
  const first = useRef(!("locks" in navigator));
  useEffect(() => {
    if (!("locks" in navigator)) return;
    const over = new AbortController();
    let done: () => void = () => undefined;
    navigator.locks
      .request(`tabletop-hazards ${o.campaign} ${o.scene}`, { signal: over.signal }, () => {
        first.current = true;
        return new Promise<void>((r) => (done = r));
      })
      .catch(() => undefined);
    return () => {
      first.current = false;
      over.abort();
      done();
    };
  }, [o.campaign, o.scene]);

  /** Everything here that acts: the areas set down, and the spells that go with those who keep them up. */
  const acting = useMemo(
    () => [
      ...o.things.all.flatMap((a): Acting[] => (acts(a.rule) && !a.rule.trap?.sprung ? [{ ...a, rule: a.rule }] : [])),
      // What burns in one hurts by itself: once for whoever starts a turn in it, however many squares they stand on.
      ...o.things.all.flatMap((a): Acting[] => {
        const dice = a.fire?.length ? (burnsFor(a) ?? "2d4") : undefined;
        return dice ? [{ ...burningPart(a, o.cell, a.on ? o.tokens.find((t) => t.id === a.on) : undefined), id: `${a.id} fire`, label: `${bare(a.label ?? "") || "It"} on fire`, rule: { start: true, dice, type: "fire" } }] : [];
      }),
      ...o.carried.flatMap((s) =>
        (s.auras ?? []).flatMap((aura): Acting[] => {
          const n = o.tokens.find((t) => t.id === s.id)?.numbers;
          const rule = n?.keeps?.name === aura.name ? n.keeps.rule : undefined;
          // One drawn by hand for the same spell stands in for it.
          if (!rule || o.things.all.some((a) => a.on === s.id && bare(a.label ?? "") === aura.name)) return [];
          return [{ id: `${s.id} ${aura.name}`, shape: "sphere", size: aura.feet, x: s.x, y: s.y, on: s.id, label: aura.name, rule: { ...rule, ...(aura.for === "foes" ? { who: s.side === "foe" ? ("heroes" as const) : ("foes" as const) } : {}) } }];
        }),
      ),
    ],
    [o.things.all, o.carried, o.tokens, o.cell],
  );
  const isIn = (a: Acting, id: string) => {
    const bearer = a.on ? at.current.tokens.find((t) => t.id === a.on) : undefined;
    return (s: Spot) => {
      if (a.on === id || (a.on && !bearer)) return false;
      const all: (Bearer & { id: string })[] = [{ ...s, id }, ...(bearer ? [{ id: bearer.id, x: bearer.x, y: bearer.y, size: bearer.size, height: bearer.height }] : [])];
      return touched(a, all, at.current.cell).some((t) => t.id === id && t.how === "in");
    };
  };
  const minds = (a: Acting, t: Shown) => a.on !== t.id && standing(t) && (!a.rule.who || a.rule.who === sideOf(t));

  const update = (id: string, c: Partial<Caught>) => setCaught((all) => all.map((x) => (x.id === id ? { ...x, ...c } : x)));
  const make = (a: Acting, t: Shown, how: How, hurt: Caught["hurt"], is?: "trap"): Caught => {
    const { blocks } = at.current;
    const facts = t.fighter?.creature ? blocks[t.fighter.creature] : undefined;
    const from = t.character ? t.numbers : facts;
    const type = a.rule.type;
    const d = t.fighter && type ? (t.fighter.defenses ?? facts) : undefined;
    const says = (list: string[], verb: string) => list.filter((x) => x.toLowerCase().includes(type!)).map((x) => `${verb} ${x.toLowerCase()}`);
    return {
      id: uuid(),
      area: a,
      name: a.label || (a.rule.trap ? "A trap" : "An area"),
      how,
      token: t.id,
      who: t.fighter ? dmName(t.fighter, t.name) : t.name,
      hurt,
      is: is ?? "open",
      player: !!t.character && !besideRef(t.character),
      bonus: a.rule.ability ? from?.saves?.[a.rule.ability] : undefined,
      hint: d ? [...says(d.immune, "immune to"), ...says(d.resist, "resists"), ...says(d.vulnerable, "vulnerable to")].join("; ") || undefined : undefined,
      since: Date.now(),
    };
  };
  const ask = useCallback(async (c: Caught) => {
    const { rule } = c.area;
    const t = at.current.tokens.find((x) => x.id === c.token);
    if (!c.player || !rule.ability || !rule.dc || !t?.character) return;
    update(c.id, { is: "asked", said: undefined });
    try {
      // A spell's that goes with its caster has no id of its own as an area: one made here.
      const area = /^[0-9a-f-]{36}$/.test(c.area.id) ? c.area.id : uuid();
      const r = await api.hazard(at.current.campaign, { do: "ask", area, name: c.name.slice(0, 60), character: t.character, ability: rule.ability, dc: rule.dc, ...(c.hurt?.total ? { damage: { amount: c.hurt.total, ...(rule.type ? { type: rule.type } : {}) } } : {}), ...(rule.half ? { half: true } : {}), ...(rule.magical ? { magical: true } : {}), ...(rule.condition ? { condition: rule.condition } : {}) });
      const made = r.asks[0];
      if (made) update(c.id, { ask: { id: made.id, until: Date.now() + made.left } });
      else update(c.id, { is: "open", said: `Not asked: ${r.why ?? "the Companion didn't say why"}` });
    } catch (e) {
      update(c.id, { is: "open", said: `Not asked: ${asError(e).message}` });
    }
  }, []);
  /** One beside a character has no sheet to be asked on: its player rolls, or the DM does, whoever's first. */
  const askBeside = useCallback(async (c: Caught) => {
    const { rule } = c.area;
    const t = at.current.tokens.find((x) => x.id === c.token);
    if (!t?.character || !besideRef(t.character) || isThing(t.character) || !rule.ability || !rule.dc || c.bonus === undefined) return;
    const how = saveMode(rule, { conditions: t.numbers?.conditions, resistsMagic: t.numbers?.resistsMagic, more: t.numbers?.saveMore?.[rule.ability] });
    if ("fails" in how) return;
    const by = at.current.guard?.(t.id);
    const r = await api.hazard(at.current.campaign, { do: "roll", area: uuid(), name: c.name.slice(0, 60), character: ownerOf(t.character), who: c.who.slice(0, 60), ability: rule.ability, dc: rule.dc, bonus: c.bonus + (by?.bonus ?? 0), ...(by ? { note: `+${by.bonus} of it from ${by.name}`.slice(0, 100) } : {}), ...how, ...((d) => (d?.length ? { dice: d } : {}))(t.numbers?.saveMore?.[rule.ability]?.dice) }).catch(() => undefined);
    const made = r?.asks[0];
    if (made) update(c.id, { ask: { id: made.id, until: Date.now() + made.left }, said: "Its player is asked. Or roll it here:" });
  }, []);
  const hurtBy = (r: Rule) => (r.dice ? roll(r.dice) : undefined);
  const add = useCallback(
    (list: Caught[]) => {
      if (!list.length) return;
      setCaught((all) => [...all.filter((c) => !list.some((n) => n.token === c.token && n.area.id === c.area.id && c.is !== "done" && c.is !== "asked")), ...list].slice(-40));
      for (const c of list) if (c.is === "open" && c.area.rule.auto) void (c.player ? ask(c) : askBeside(c));
    },
    [ask, askBeside],
  );

  // ---- Coming in, and turns ----

  const spot = o.fight?.turn ? `${o.fight.id} ${o.fight.round} ${o.fight.turn}` : "";
  /** Once a turn for each: who has come in, or started there. */
  const once = useRef({ spot: "", did: new Set<string>() });
  const places = useRef<Map<string, Spot>>();
  const key = o.tokens.map((t) => `${t.id} ${t.x} ${t.y} ${t.height ?? 0} ${t.size}`).join();
  useEffect(() => {
    if (!o.ready) return void (places.current = undefined);
    const was = places.current;
    places.current = new Map(o.tokens.map((t) => [t.id, { x: t.x, y: t.y, size: t.size, height: t.height }]));
    if (!was || !first.current) return;
    if (once.current.spot !== spot) once.current = { spot, did: new Set() };
    const list: Caught[] = [];
    for (const t of o.tokens) {
      if (t.floats !== undefined) continue;
      const from = was.get(t.id);
      const to = places.current.get(t.id)!;
      if (!from || (from.x === to.x && from.y === to.y && (from.height ?? 0) === (to.height ?? 0))) continue;
      for (const a of acting) {
        if (!(a.rule.enter || a.rule.trap) || !minds(a, t)) continue;
        const k = `${a.id} ${t.id}`;
        if ((spot && !a.rule.trap && once.current.did.has(k)) || !entered(isIn(a, t.id), from, to, o.cell, o.land)) continue;
        if (spot) once.current.did.add(k);
        list.push(a.rule.trap ? make(a, t, "trap", undefined, "trap") : make(a, t, "enter", hurtBy(a.rule)));
      }
    }
    add(list);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, o.ready]);

  const turns = useRef<{ seen: Set<string>; last?: { fight: string; turn: string } }>();
  useEffect(() => {
    if (!o.ready || !o.fight?.turn) return;
    const { fight } = o;
    const had = turns.current;
    if (!had) return void (turns.current = { seen: new Set([spot]), last: { fight: fight.id, turn: fight.turn! } });
    const ended = had.last?.fight === fight.id && had.last.turn !== fight.turn ? had.last.turn : undefined;
    had.last = { fight: fight.id, turn: fight.turn! };
    // Gone back to, or here already: nothing twice.
    if (had.seen.has(spot) || !first.current) return;
    had.seen.add(spot);
    once.current = { spot, did: new Set() };
    const line = fight.order.find((f) => f.key === ended);
    if (line) at.current.ended?.(o.tokens.filter((t) => t.floats === undefined && isOf(line, t)));
    const of = (turn: string | undefined, on: "start" | "end") => {
      const line = fight.order.find((f) => f.key === turn);
      if (!line) return [];
      return o.tokens.flatMap((t) =>
        !isOf(line, t)
          ? []
          : acting.flatMap((a) => {
              if (!a.rule[on] || a.rule.trap || !minds(a, t) || !isIn(a, t.id)(t)) return [];
              if (on === "start") once.current.did.add(`${a.id} ${t.id}`);
              return [make(a, t, on, hurtBy(a.rule))];
            }),
      );
    };
    add([...of(ended, "end"), ...of(fight.turn!, "start")]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spot, o.ready]);

  // ---- Traps, to be noticed ----

  const watched = o.things.all.filter((a) => a.rule?.trap && !a.shown && !a.rule.trap.sprung);
  const eyed = useRef(new Map<string, Spot>());
  const alert = o.tokens.map((t) => (t.character ? `${t.character} ${t.numbers?.perception ?? 0}` : "")).join();
  useEffect(() => {
    if (!o.ready) return;
    const before = eyed.current;
    eyed.current = new Map(o.tokens.map((t) => [t.id, { x: t.x, y: t.y, size: t.size, height: t.height }]));
    if (!first.current || !watched.length) return;
    for (const a of watched) {
      const trap = a.rule!.trap!;
      const l = lying(a, o.cell);
      const who = o.tokens.filter((t) => {
        if (!t.character || besideRef(t.character) || trap.found?.includes(t.character) || (t.numbers?.perception ?? 0) < trap.dc) return false;
        const from = before.get(t.id);
        // Every square or so of the way, where it stands now first.
        const way = [{ x: t.x, y: t.y }, ...(from ? along(from, t, o.cell).filter((_, i) => i % 4 === 0) : [])];
        const near = way.map((p) => ({ p, ...nearest(l, p, covers(l, p)) })).filter((n) => n.far <= (trap.feet / 5) * o.cell + (t.size / 2) * o.cell);
        // A wall between: not from there.
        return near.slice(0, 6).some((n) => !o.sees || n.far === 0 || o.sees(n.p)({ x: n.at.x + (n.p.x - n.at.x) * 0.02, y: n.at.y + (n.p.y - n.at.y) * 0.02 }));
      });
      if (!who.length) continue;
      o.things.change({ remove: [], put: [{ ...a, rule: { ...a.rule!, trap: { ...trap, found: [...(trap.found ?? []), ...new Set(who.map((t) => t.character!))].slice(0, 60) } } }] }, true);
      setFound((all) => [...all, { id: uuid(), several: new Set(who.map((t) => t.character)).size > 1, who: who.map((t) => `${t.name} (passive Perception ${t.numbers!.perception})`).join(", "), name: a.label || "A trap", area: a.id }].slice(-4));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, alert, o.ready, watched.map((a) => `${a.id} ${a.x} ${a.y} ${JSON.stringify(a.rule!.trap)}`).join()]);

  // ---- What comes of it ----

  const settle = useCallback(async (c: Caught, success: boolean | undefined, text = "") => {
    // Its player was asked, and the DM was first.
    if (c.is === "open" && c.ask) void api.hazard(at.current.campaign, { do: "stop", id: c.ask.id }).catch(() => undefined);
    const { rule } = c.area;
    const t = at.current.tokens.find((x) => x.id === c.token);
    if (!t) return update(c.id, { is: "done", said: "It isn't on the map any more.", since: Date.now() });
    const amount = lands(rule, c.hurt?.total ?? 0, success);
    const targets: Target[] = [];
    if (t.fighter) {
      const key = t.fighter.key;
      const had = t.fighter.conditions ?? [];
      if (amount) targets.push({ name: t.name, monster: t.fighter, change: { do: "hurt", key, amount } });
      if (rule.condition && !success && !had.some((x) => x.toLowerCase() === rule.condition)) targets.push({ name: t.name, monster: t.fighter, change: { do: "conditions", key, conditions: [...had, rule.condition], ...(whoKeeps(c.area) ? { held: { by: whoKeeps(c.area)!, name: bare(c.area.label ?? "").slice(0, 60) || "A spell", gives: rule.condition } } : {}) } });
    } else if (t.character) {
      if (amount) targets.push({ name: t.name, character: t.character, change: { do: "damage", amount, ...(rule.type ? { type: rule.type } : {}), ...(rule.magical ? { magical: true } : {}) } });
      if (rule.condition && !success) targets.push({ name: t.name, character: t.character, change: { do: "condition", name: rule.condition, on: true, ...(c.area.label ? { from: c.area.label.slice(0, 60) } : {}) } });
    }
    const went = success === undefined ? "" : success ? "saved" : "failed";
    update(c.id, { is: "done", said: [went && `${went}${text ? ` (${text})` : ""}`, targets.length ? "" : t.fighter || t.character ? (rule.dice || rule.condition ? "nothing happens" : "") : "it has no hit points here"].filter(Boolean).join(": "), since: Date.now() });
    if (targets.length) await at.current.changes.act("hazard", targets);
  }, []);
  const of = (id: string) => now.current.find((c) => c.id === id);
  const throwFor = (c: Caught) => {
    const { rule } = c.area;
    if (!rule.ability) return settle(c, undefined);
    const t = at.current.tokens.find((x) => x.id === c.token);
    const facts = t?.fighter?.creature ? at.current.blocks[t.fighter.creature] : undefined;
    // A character's own is asked on their phone, where the auras round them are offered.
    const by = t?.character && besideRef(t.character) ? at.current.guard?.(t.id) : undefined;
    const r = save(rule, { bonus: (c.bonus ?? 0) + (by?.bonus ?? 0), conditions: t?.fighter?.conditions ?? t?.numbers?.conditions, resistsMagic: t?.character ? t.numbers?.resistsMagic : facts?.resistsMagic, more: t?.numbers?.saveMore?.[rule.ability] });
    return settle(c, r.success, by ? `${r.text}, with ${by.name}` : r.text);
  };

  // Those asked: how they stand, when the companion says something moved, and by the clock in case that's lost.
  const waiting = caught.filter((c) => (c.is === "asked" || c.is === "open") && c.ask).map((c) => c.ask!.id).join();
  const look = useCallback(async () => {
    const ids = now.current.filter((c) => (c.is === "asked" || c.is === "open") && c.ask).map((c) => c.ask!.id);
    if (!ids.length) return;
    const r = await api.hazard(at.current.campaign, { do: "look", ids }).catch(() => undefined);
    for (const a of r?.asks ?? []) {
      const open = now.current.find((x) => x.ask?.id === a.id && x.is === "open");
      if (open && a.boon?.saved !== undefined) {
        void settle({ ...open, ask: undefined }, a.boon.saved, a.boon.text);
        continue;
      }
      const c = now.current.find((x) => x.ask?.id === a.id && x.is === "asked");
      if (!c || !a.over) continue;
      // Its sheet has it already: the companion put it there.
      const amount = lands(c.area.rule, c.hurt?.total ?? 0, a.success);
      update(c.id, { is: "done", since: Date.now(), said: a.success === undefined ? "closed" : [a.success ? "saved" : "failed", amount ? `${amount}${c.area.rule.type ? ` ${c.area.rule.type}` : ""} damage` : "", !a.success && c.area.rule.condition ? c.area.rule.condition : ""].filter(Boolean).join(", ") });
    }
  }, []);
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => void look(), LOOK_MS);
    return () => clearInterval(t);
  }, [waiting, look]);

  // Old ones go by themselves.
  useEffect(() => {
    if (!caught.length && !found.length) return;
    const t = setInterval(() => setCaught((all) => {
      const left = all.filter((c) => Date.now() - c.since < (c.is === "done" ? SAID_MS : KEPT_MS));
      return left.length === all.length ? all : left;
    }), 1000);
    return () => clearInterval(t);
  }, [caught.length > 0, found.length > 0]);

  const take = async (c: Caught) => {
    if (!c.ask) return update(c.id, { is: "open" });
    const r = await api.hazard(at.current.campaign, { do: "stop", id: c.ask.id }).catch(() => undefined);
    const a = r?.asks[0];
    // They answered just before: that's how it went.
    if (a?.success !== undefined) return look();
    update(c.id, { is: "open", ask: undefined, said: r ? undefined : "The Companion can't be reached: the player may still answer." });
  };
  return {
    caught,
    found,
    heard: () => void look(),
    throw: (ids) => ids.forEach((id) => { const c = of(id); if (c?.is === "open") void throwFor(c); }),
    settle: (id, success) => { const c = of(id); if (c?.is === "open") void settle(c, success); },
    ask: (id) => { const c = of(id); if (c?.is === "open") void ask(c); },
    take: (id) => { const c = of(id); if (c) void take(c); },
    spring: (id) => {
      const c = of(id);
      const a = c && at.current.things.all.find((x) => x.id === c.area.id);
      if (!c || !a?.rule?.trap) return;
      const { trap } = a.rule;
      at.current.things.change({ remove: [], put: [{ ...a, shown: true, rule: { ...a.rule, trap: { ...trap, ...(trap.once ? { sprung: true } : {}) } } }] }, true);
      const area: Acting = { ...a, rule: a.rule };
      const { tokens, cell, sees } = at.current;
      const l = lying(a, cell);
      const mid = l.circle !== undefined || !l.corners ? l.from : { x: l.corners.reduce((n, p) => n + p.x, 0) / l.corners.length, y: l.corners.reduce((n, p) => n + p.y, 0) / l.corners.length };
      const near = trap.burst ? touched({ shape: "sphere", size: trap.burst, x: mid.x, y: mid.y, ...(a.height ? { height: a.height } : {}) }, tokens, cell, sees).filter((t) => t.how === "in" && !t.covered).map((t) => t.id) : [];
      const hurt = hurtBy(a.rule);
      const hit = tokens.filter((t) => (t.id === c.token || near.includes(t.id)) && (t.fighter || t.character) && standing(t));
      setCaught((all) => all.filter((x) => !(x.is === "trap" && x.area.id === a.id)));
      add(hit.map((t) => make(area, t, "trap", hurt)));
    },
    show: (id) => {
      const a = at.current.things.all.find((x) => x.id === id);
      if (a) at.current.things.change({ remove: [], put: [{ ...a, shown: true }] }, true);
      setFound((all) => all.filter((f) => f.area !== id));
    },
    drop: (id) => {
      for (const c of now.current) if ((!id || c.id === id) && c.is === "asked" && c.ask) void api.hazard(at.current.campaign, { do: "stop", id: c.ask.id }).catch(() => undefined);
      setCaught((all) => (id ? all.filter((c) => c.id !== id) : []));
      setFound((all) => (id ? all.filter((f) => f.id !== id) : []));
    },
  };
}
export type { SaveAbility };
