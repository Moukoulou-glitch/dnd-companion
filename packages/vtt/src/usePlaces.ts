import { useEffect, useMemo, useRef, useState } from "react";
import { isThing, ownerOf, type BridgeCharacter, type Fight } from "@dnd/vtt-contract";
import type { Away } from "./useBesides";
import { castKey, driftOf, ofWhom, stays } from "./shared/casts";
import type { Area, AreaKind, SpellArea } from "./shared/areas";
import { COLORS, lookOf, staysAs } from "./shared/fx";
import type { Rule } from "./shared/hazards";
import type { Numbers } from "./shared/numbers";
import type { Placing, Put } from "./PlaceTool";
import type { Shown } from "./TokenLayer";
import type { Things } from "./useThings";

/** A spell just cast or kept up that has a place on the map, and none yet. */
export interface Offer {
  key: string;
  name: string;
  /** With whose it is: as it's called on the map. */
  called: string;
  whose: string;
  placing: Placing;
  /** Its token, when it's one that's moved about. */
  thing?: Away | undefined;
}
/** One without concentration is offered for so long after it's cast. */
const OFFERED_MS = 10 * 60_000;
/** A sheet or a combat may be a moment behind. */
const OVER_MS = 1200;
const OVER_FOE_MS = 4000;
const colour = (name: string) => `#${COLORS[staysAs(name)?.look ?? lookOf({ spell: name }).look][0].toString(16).padStart(6, "0")}`;

/**
 * Spells that stay on the map: the DM is asked where each goes as it's cast, and its area leaves as its caster stops
 * keeping it up. By the sheets and the combat; one set down by hand under the same name counts as its place.
 */
export function usePlaces(o: { scene: string; ready: boolean; tokens: Shown[]; characters: BridgeCharacter[]; numbers: ReadonlyMap<string, Numbers | "unread">; fight: Fight | null; spells: readonly SpellArea[]; things: Things<Area>; besides: readonly Away[]; /** Spells that ended, by what their areas were called. */ ended?: (labels: string[]) => void }) {
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const [cast, setCast] = useState<{ id: string; owner: string; spell: string; at: number }[]>([]);
  const byName = useMemo(() => new Map(o.spells.map((s) => [castKey("", s.name), s])), [o.spells]);
  const read = (id: string) => {
    const n = o.numbers.get(id);
    return n && n !== "unread" ? n : undefined;
  };
  const kindOf = (s: Pick<SpellArea, "shape" | "size" | "width" | "tall" | "rough" | "name">, rule: Rule | undefined): AreaKind & { rule?: Rule; shown?: boolean } => ({ shape: s.shape, size: s.size, ...(s.width ? { width: s.width } : {}), ...(s.tall ? { tall: s.tall } : {}), ...(s.rough ? { rough: true } : {}), color: colour(s.name), label: s.name, ...(rule ? { rule } : {}) });

  const offers = useMemo((): Offer[] => {
    if (!o.ready) return [];
    const out: Offer[] = [];
    const add = (who: string, token: Shown, whose: string, name: string, rule: Rule | undefined, more: { key?: string; by?: false } = {}) => {
      const key = more.key ?? castKey(who, name);
      const spell = byName.get(castKey("", name));
      const drift = driftOf(name);
      const its = spell && stays(name) ? spell : undefined;
      // A character's says whose it is; a monster's would tell the players who.
      const called = ofWhom(name, token.fighter ? undefined : whose);
      if (skipped.has(key) || o.things.all.some((a) => a.by === key || (!a.by && a.label && castKey("", a.label) === castKey("", name)))) return;
      const thing = drift && o.besides.find((b) => isThing(b.id) && b.owner === who && castKey("", b.name) === castKey("", name));
      const made = its ? kindOf(its, rule ?? its.rule) : drift?.area ? kindOf({ ...drift.area, name }, rule) : undefined;
      const area = made && { ...made, label: called.slice(0, 60), ...(token.hidden ? {} : { shown: true }), ...(more.by === false ? {} : { by: key }) };
      if (thing) return void out.push({ key, name, called, whose, thing, placing: { thing: thing.size, ...(area ? { area: { ...area, ...(drift.area?.around ? {} : { mid: true as const }) } } : {}) } });
      // Its token is there already, or it's a creature of its own.
      if (drift && !token.fighter) return;
      if (!area || !its) return;
      out.push({ key, name, called, whose, placing: { area, ...(its.self ? { from: { id: token.id, x: token.x, y: token.y, size: token.size, height: token.height } } : {}) } });
    };
    for (const t of o.tokens) {
      const n = t.character && !isThing(t.character) ? read(t.character) : undefined;
      if (n?.keeps && !n.keeps.held) add(t.character!, t, t.name, n.keeps.name, n.keeps.rule);
      if (t.fighter?.concentration && t.fighter.hp !== 0) add(t.fighter.key, t, t.name, t.fighter.concentration, undefined);
    }
    for (const b of o.besides) {
      if (!isThing(b.id) || out.some((x) => x.thing?.id === b.id) || skipped.has(b.id)) continue;
      const t = o.tokens.find((x) => x.character === b.owner);
      if (t && !read(b.owner)?.keeps?.name.startsWith(b.name)) out.push({ key: b.id, name: b.name, called: ofWhom(b.name, b.whose), whose: b.whose, thing: b, placing: { thing: b.size } });
    }
    for (const c of cast) {
      const t = o.tokens.find((x) => x.character === c.owner);
      const s = o.spells.find((x) => x.id === c.spell);
      if (t && s && !s.conc && stays(s.name)) add(c.owner, t, t.name, s.name, s.rule && { ...s.rule, ...(read(c.owner)?.dc ? { dc: read(c.owner)!.dc! } : {}) }, { key: c.id, by: false });
    }
    return out;
  }, [o.ready, o.tokens, o.numbers, o.besides, o.things.all, byName, skipped, cast]);

  // Said no to: till it ends, then it may be asked again.
  const up = new Set([...o.characters.flatMap((c) => (read(c.id)?.keeps ? [castKey(c.id, read(c.id)!.keeps!.name)] : [])), ...(o.fight?.order ?? []).flatMap((f) => (f.concentration ? [castKey(f.key, f.concentration)] : [])), ...[...o.numbers.keys()].filter(isThing), ...cast.map((c) => c.id)]);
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
        if (!a.by || up.has(a.by)) return false;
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

  return {
    offers,
    skip: (key: string) => {
      setSkipped((was) => new Set([...was, key]));
      setCast((all) => all.filter((c) => c.id !== key));
    },
    /** A character cast something just now. */
    heard: (owner: string, d: { id: string; spell?: string }) => d.spell && setCast((all) => (all.some((c) => c.id === d.id) ? all : [...all, { id: d.id, owner, spell: d.spell!, at: Date.now() }])),
    placed: (key: string) => setCast((all) => all.filter((c) => c.id !== key)),
  };
}
export type { Put };
