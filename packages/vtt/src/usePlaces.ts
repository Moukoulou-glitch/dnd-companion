import { useEffect, useMemo, useRef, useState } from "react";
import { isThing, ownerOf, type BridgeCharacter, type Fight } from "@dnd/vtt-contract";
import type { Away } from "./useBesides";
import { castKey, driftOf, ofWhom, stays } from "./shared/casts";
import { areaInText, type Area, type AreaKind, type SpellArea } from "./shared/areas";
import { COLORS, lookOf, staysAs } from "./shared/fx";
import type { Rule } from "./shared/hazards";
import type { Numbers } from "./shared/numbers";
import type { Placing, Put } from "./PlaceTool";
import type { ToPlace } from "./shared/live";
import type { Shown } from "./TokenLayer";
import type { Things } from "./useThings";

/** A spell just cast or kept up that has a place on the map, and none yet. */
export interface Offer {
  key: string;
  name: string;
  /** With whose it is: as it's called on the map. */
  called: string;
  whose: string;
  /** Whose it is: a character's id, a monster's key. */
  who: string;
  /** Its caster's token. */
  token?: string | undefined;
  /** It strikes once: where it goes off. With the area that's there now. */
  aim?: true | undefined;
  placed?: string | undefined;
  placing: Placing;
  /** Its token, when it's one that's moved about. */
  thing?: Away | undefined;
}
/** One without concentration is offered for so long after it's cast. */
const OFFERED_MS = 10 * 60_000;
/** A sheet or a combat may be a moment behind. */
const OVER_MS = 1200;
const OVER_FOE_MS = 4000;
/** One that strikes once: aimed with so long, and there so long after it went off. */
const AIMED_MS = 3 * 60_000;
const WENT_MS = 3500;
const colour = (name: string) => `#${COLORS[staysAs(name)?.look ?? lookOf({ spell: name }).look][0].toString(16).padStart(6, "0")}`;

/**
 * Spells that stay on the map: the DM is asked where each goes as it's cast, and its area leaves as its caster stops
 * keeping it up. By the sheets and the combat; one set down by hand under the same name counts as its place.
 */
export function usePlaces(o: { scene: string; ready: boolean; tokens: Shown[]; characters: BridgeCharacter[]; numbers: ReadonlyMap<string, Numbers | "unread">; fight: Fight | null; spells: readonly SpellArea[]; things: Things<Area>; besides: readonly Away[]; /** Spells that ended, by what their areas were called. */ ended?: (labels: string[]) => void }) {
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const [cast, setCast] = useState<{ id: string; owner: string; spell: string; at: number; /** A monster's own, not a spell of the content's. */ area?: SpellArea }[]>([]);
  const byName = useMemo(() => new Map(o.spells.map((s) => [castKey("", s.name), s])), [o.spells]);
  const read = (id: string) => {
    const n = o.numbers.get(id);
    return n && n !== "unread" ? n : undefined;
  };
  const kindOf = (s: Pick<SpellArea, "shape" | "size" | "width" | "tall" | "rough" | "name">, rule: Rule | undefined): AreaKind & { rule?: Rule; shown?: boolean } => ({ shape: s.shape, size: s.size, ...(s.width ? { width: s.width } : {}), ...(s.tall ? { tall: s.tall } : {}), ...(s.rough ? { rough: true } : {}), color: colour(s.name), label: s.name, ...(rule ? { rule } : {}) });

  const offers = useMemo((): Offer[] => {
    if (!o.ready) return [];
    const out: Offer[] = [];
    const add = (who: string, token: Shown, whose: string, name: string, rule: Rule | undefined, more: { key?: string; by?: false; aim?: true; area?: SpellArea } = {}) => {
      const key = more.key ?? castKey(who, name);
      const spell = more.area ?? byName.get(castKey("", name));
      const drift = driftOf(name);
      const its = spell && (stays(name) || more.aim) ? spell : undefined;
      // A character's says whose it is; a monster's would tell the players who.
      const called = ofWhom(name, token.fighter ? undefined : whose);
      if (skipped.has(key)) return;
      const placed = more.aim && o.things.all.find((a) => a.aim && a.by === castKey(who, name))?.id;
      if (!more.aim && o.things.all.some((a) => a.by === key || (!a.by && a.label && castKey("", a.label) === castKey("", name)))) return;
      const thing = drift && o.besides.find((b) => isThing(b.id) && b.owner === who && castKey("", b.name) === castKey("", name));
      const made = its ? kindOf(its, rule ?? its.rule) : drift?.area ? kindOf({ ...drift.area, name }, rule) : undefined;
      const area = made && { ...made, label: called.slice(0, 60), ...(token.hidden || (more.aim && token.fighter) ? {} : { shown: true }), ...(more.aim ? { by: castKey(who, name), aim: true as const } : more.by === false ? {} : { by: key }) };
      const reach = spell?.reach && !spell.self ? { x: token.x, y: token.y, feet: spell.reach } : undefined;
      if (thing) return void out.push({ key, who, token: token.id, name, called, whose, thing, placing: { thing: thing.size, ...(area ? { area: { ...area, ...(drift.area?.around ? {} : { mid: true as const }) } } : {}) } });
      // Its token is there already, or it's a creature of its own.
      if (drift && !token.fighter && !more.aim) return;
      if (!area || !its) return;
      out.push({ key, who, token: token.id, name, called, whose, ...(more.aim ? { aim: true } : {}), ...(placed ? { placed } : {}), placing: { area, ...(reach ? { reach } : {}), ...(its.self ? { from: { id: token.id, x: token.x, y: token.y, size: token.size, height: token.height } } : {}) } });
    };
    for (const t of o.tokens) {
      const n = t.character && !isThing(t.character) ? read(t.character) : undefined;
      if (n?.keeps && !n.keeps.held) add(t.character!, t, t.name, n.keeps.name, n.keeps.rule);
      if (t.fighter?.concentration && t.fighter.hp !== 0) add(t.fighter.key, t, t.name, t.fighter.concentration, undefined);
    }
    for (const b of o.besides) {
      if (!isThing(b.id) || out.some((x) => x.thing?.id === b.id) || skipped.has(b.id)) continue;
      const t = o.tokens.find((x) => x.character === b.owner);
      if (t && !read(b.owner)?.keeps?.name.startsWith(b.name)) out.push({ key: b.id, who: b.owner, name: b.name, called: ofWhom(b.name, b.whose), whose: b.whose, thing: b, placing: { thing: b.size } });
    }
    for (const c of cast) {
      // A monster's: by its stat block, or the content's own spell of that name. One that stays goes as it concentrates on it.
      if (c.owner.startsWith("m:")) {
        const t = o.tokens.find((x) => x.fighter?.key === c.owner);
        const s = c.area ?? byName.get(castKey("", c.spell));
        if (!t || !s) continue;
        if (c.area || (s.strikes && !stays(s.name) && !driftOf(s.name))) add(c.owner, t, t.name, s.name, undefined, { key: c.id, aim: true, area: s });
        else if (!out.some((x) => x.key === castKey(c.owner, s.name))) add(c.owner, t, t.name, s.name, undefined);
        continue;
      }
      const t = o.tokens.find((x) => x.character === c.owner);
      const s = o.spells.find((x) => x.id === c.spell);
      if (t && s?.strikes && !stays(s.name) && !driftOf(s.name)) add(c.owner, t, t.name, s.name, undefined, { key: c.id, aim: true });
      else if (t && s && !s.conc && stays(s.name)) add(c.owner, t, t.name, s.name, s.rule && { ...s.rule, ...(read(c.owner)?.dc ? { dc: read(c.owner)!.dc! } : {}) }, { key: c.id, by: false });
    }
    return out;
  }, [o.ready, o.tokens, o.numbers, o.besides, o.things.all, byName, skipped, cast]);

  // Said no to: till it ends, then it may be asked again.
  const up = new Set([...o.characters.flatMap((c) => (read(c.id)?.keeps ? [castKey(c.id, read(c.id)!.keeps!.name)] : [])), ...(o.fight?.order ?? []).flatMap((f) => (f.concentration ? [castKey(f.key, f.concentration)] : [])), ...[...o.numbers.keys()].filter(isThing), ...cast.flatMap((c) => [c.id, ...(c.owner.startsWith("m:") ? [castKey(c.owner, c.spell)] : [])])]);
  const ended = [...skipped].filter((k) => !up.has(k)).join("|");
  useEffect(() => {
    if (ended) setSkipped((was) => new Set([...was].filter((k) => !ended.split("|").includes(k))));
  }, [ended]);
  useEffect(() => {
    if (!cast.length) return;
    const t = setTimeout(() => setCast((all) => all.filter((c) => Date.now() - c.at < OFFERED_MS)), OFFERED_MS);
    return () => clearTimeout(t);
  }, [cast]);

  // Kept up no more: its area goes.
  const act = useRef(o.things.change);
  act.current = o.things.change;
  const told = useRef(o.ended);
  told.current = o.ended;
  /** Those of the combat this page has been told of: one not told yet says nothing of who has stopped. */
  const met = useRef(new Set<string>());
  for (const f of o.fight?.order ?? []) met.current.add(f.key);
  const over = !o.ready
    ? []
    : o.things.all.filter((a) => {
        if (!a.by || a.aim || up.has(a.by)) return false;
        const who = a.by.split(" ")[0]!;
        // Not one of ours to know of, or not read yet.
        return who.startsWith("m:") ? met.current.has(who) : !!read(ownerOf(who));
      });
  const gone = over.map((a) => a.id).join();
  const labels = over.map((a) => a.label ?? "").join("\n");
  const foes = over.some((a) => a.by!.startsWith("m:"));
  useEffect(() => {
    if (!gone) return;
    const t = setTimeout(() => {
      told.current?.(labels.split("\n").filter(Boolean));
      act.current({ remove: gone.split(","), put: [] }, true);
    }, foes ? OVER_FOE_MS : OVER_MS);
    return () => clearTimeout(t);
  }, [gone, foes]);

  // One that strikes once is aimed with for a while, and for its caster's own turn.
  const turn = o.fight?.turn ? `${o.fight.round} ${o.fight.turn}` : "";
  const aimed = o.things.all.filter((a) => a.aim).map((a) => a.id).join();
  const began = useRef(new Map<string, { at: number; turn: string }>());
  useEffect(() => {
    if (!aimed || !o.ready) return;
    const look = () => {
      for (const id of aimed.split(",")) if (!began.current.has(id)) began.current.set(id, { at: Date.now(), turn });
      const old = aimed.split(",").filter((id) => ((b) => b.turn !== turn || Date.now() - b.at > AIMED_MS)(began.current.get(id)!));
      if (old.length) act.current({ remove: old, put: [] }, true);
    };
    look();
    const t = setInterval(look, 5000);
    return () => clearInterval(t);
  }, [aimed, turn, o.ready]);
  const going = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => () => going.current.forEach(clearTimeout), []);

  return {
    offers,
    /** It went off: seen there a moment longer, then put away. */
    went: (who: string, name: string): Area | undefined => {
      const a = o.things.all.find((x) => x.aim && x.by === castKey(who, name));
      setCast((all) => all.filter((c) => !(c.owner === who && who.startsWith("m:") && castKey(who, c.spell) === castKey(who, name)) && !(c.owner === who && o.spells.some((s) => s.id === c.spell && s.strikes && castKey(who, s.name) === castKey(who, name)))));
      if (!a) return undefined;
      // A monster's wasn't shown to the players while it was aimed.
      if (!a.shown && o.tokens.some((t) => t.fighter?.key === who && !t.hidden)) act.current({ remove: [], put: [{ ...a, shown: true }] }, true);
      const fresh = !going.current.has(a.id);
      clearTimeout(going.current.get(a.id));
      going.current.set(a.id, setTimeout(() => (going.current.delete(a.id), act.current({ remove: [a.id], put: [] }, true)), WENT_MS));
      return fresh ? a : undefined;
    },
    skip: (key: string) => {
      setSkipped((was) => new Set([...was, key]));
      setCast((all) => all.filter((c) => c.id !== key));
    },
    /** A monster is about to do something to everyone in a place. Its offer's key, when it has an area the map knows. */
    aim: (m: { from: string; name: string; text?: string | undefined; off?: boolean | undefined }): string | undefined => {
      const key = `aim ${castKey(m.from, m.name)}`;
      const old = o.things.all.filter((a) => a.aim && a.by?.startsWith(`${m.from} `)).map((a) => a.id);
      const area = m.text ? areaInText(m.name, m.text) : undefined;
      // One thing at a time: what it was about to do before gives way.
      setCast((all) => [...all.filter((c) => c.owner !== m.from), ...(!m.off && (area || (!m.text && byName.has(castKey("", m.name)))) ? [{ id: key, owner: m.from, spell: m.name, at: Date.now(), ...(area ? { area } : {}) }] : [])]);
      setSkipped((was) => new Set([...was].filter((k) => k !== key && k !== castKey(m.from, m.name))));
      if (old.length) act.current({ remove: old, put: [] }, true);
      return m.off ? undefined : key;
    },
    /** A character cast something just now. */
    heard: (owner: string, d: { id: string; spell?: string }) => d.spell && setCast((all) => (all.some((c) => c.id === d.id) ? all : [...all, { id: d.id, owner, spell: d.spell!, at: Date.now() }])),
    /** Set down: one that stays isn't asked about again; one that strikes may be moved till it does. */
    placed: (o: Offer) => !o.aim && setCast((all) => all.filter((c) => c.id !== o.key)),
  };
}
/** As its caster's player is told of it: how it looks there, and nothing of what it does. */
export const toPlace = (o: Offer): ToPlace => {
  const { rule: _r, by: _b, shown: _s, aim: _a, on: _o, ...area } = o.placing.area ?? ({} as NonNullable<Placing["area"]>);
  const { shape, size, width, tall, color, label, rough, mid } = area;
  return { key: o.key, name: o.name, ...(o.placed ? { placed: true } : {}), ...(o.placing.reach ? { reach: o.placing.reach.feet } : {}), ...(o.token ? { token: o.token } : {}), ...(o.placing.from ? { from: true } : {}), ...(o.placing.thing ? { thing: o.placing.thing } : {}), ...(o.placing.area ? { area: { shape, size, color, ...(width ? { width } : {}), ...(tall ? { tall } : {}), ...(label ? { label } : {}), ...(rough ? { rough } : {}), ...(mid ? { mid } : {}) } } : {}) };
};
export type { Put };
