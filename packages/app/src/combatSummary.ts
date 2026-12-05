import type { ContentRegistry, DerivedSheet } from "@dnd/engine";
import type { Character } from "@dnd/schema";
import type { HistoryEntry } from "@dnd/store";
import type { RollRecord } from "./rolls";

/** What a fight came to, from the changes recorded between Start combat and End combat, and the rolls made in it. */
export interface CombatSummary {
  rounds: number;
  /** How long it was by the clock (real minutes at the table). */
  minutes: number;
  dealt: { total: number; byType: Record<string, number>; rolls: { title: string; total: number }[] };
  attacks: { made: number; crits: number; ones: number };
  saves: number;
  taken: { total: number; temp: number; hits: number; biggest: number; lowest: number; down: boolean };
  healed: { self: number; tempGained: number; rolled: number; companions: number; party: { name: string; amount: number }[] };
  spells: { name: string; level: number; how: string; count: number }[];
  used: { label: string; count: number }[];
  items: { label: string; count: number }[];
  ammo: { label: string; count: number }[];
  summoned: string[];
  still: { name: string; left?: string; fromFight: boolean }[];
  concentration?: { name: string; left?: string };
  deathSaves?: { successes: number; failures: number };
}

const minutesText = (m: number) => (m >= 60 ? `${Math.round((m / 60) * 10) / 10} h` : `${m} min`);
const roundsLeft = (e: { rounds?: number | undefined; minutes?: number | undefined }) => (e.rounds !== undefined ? `${e.rounds} ${e.rounds === 1 ? "round" : "rounds"} left` : e.minutes !== undefined ? `${minutesText(e.minutes)} left` : undefined);

function tally(list: { label: string; count: number }[], label: string, n = 1) {
  const x = list.find((y) => y.label === label);
  if (x) x.count += n;
  else list.push({ label, count: n });
}

/**
 * The summary of the fight that the last End combat closed: `history` is the character's whole history (the fight is
 * between the last Start combat and the End combat after it), `rolls` the character's saved rolls, `end` and `sheet`
 * the character as it is now. `party`: healing sent to party members during the fight, kept by the app.
 */
export function combatSummary(history: readonly HistoryEntry[], rolls: readonly RollRecord[], end: Character, sheet: DerivedSheet, reg: ContentRegistry, party: { name: string; amount: number; at: number }[] = []): CombatSummary | undefined {
  let stop = -1;
  for (let i = history.length - 1; i >= 0; i--)
    if (history[i]!.op.type === "endCombat") {
      stop = i;
      break;
    }
  if (stop < 0) return undefined;
  let start = -1;
  for (let i = stop - 1; i >= 0; i--)
    if (history[i]!.op.type === "startCombat") {
      start = i;
      break;
    }
  if (start < 0) return undefined;
  const fight = history.slice(start + 1, stop);
  const t0 = Number(history[start]!.op.at.slice(0, 13));
  const t1 = Number(history[stop]!.op.at.slice(0, 13));
  const inFight = (at: number) => at >= t0 && at <= t1 + 5000;
  const opIds = new Set(fight.map((h) => h.op.id));

  // Rounds: the highest round reached (turns started).
  let rounds = 0;
  for (const h of fight) if (h.op.type === "startTurn") rounds++;

  // Rolls made in the fight: damage (and healing) rolled, attacks, saves.
  const dealt: CombatSummary["dealt"] = { total: 0, byType: {}, rolls: [] };
  const attacks = { made: 0, crits: 0, ones: 0 };
  let saves = 0;
  let rolledHealing = 0;
  for (const r of rolls.filter((x) => inFight(x.at))) {
    if (r.kind === "damage") {
      const healing = r.mainType === "healing" || !!r.byType?.healing;
      if (healing) {
        rolledHealing += r.total;
        continue;
      }
      dealt.total += r.total;
      dealt.rolls.push({ title: r.title, total: r.total });
      for (const [t, n] of Object.entries(r.byType ?? { [r.mainType ?? "damage"]: r.total })) dealt.byType[t] = (dealt.byType[t] ?? 0) + n;
    } else if (r.attack) {
      attacks.made++;
      if (r.crit) attacks.crits++;
      if (r.fumble) attacks.ones++;
    } else if (/save|saving throw/i.test(r.title)) saves++;
  }
  dealt.rolls.sort((a, b) => b.total - a.total);

  // Hit points: what you took (temporary hit points first), what you healed, the lowest you fell to.
  const taken = { total: 0, temp: 0, hits: 0, biggest: 0, lowest: Infinity, down: false };
  const healed: CombatSummary["healed"] = { self: 0, tempGained: 0, rolled: rolledHealing, companions: 0, party: [] };
  for (const h of fight) {
    const p = h.op.payload as { companion?: string; amount?: number };
    if (h.op.type === "heal" && p.companion) healed.companions += p.amount ?? 0;
    if (!h.hp) continue;
    const lost = Math.max(0, h.hp.before - h.hp.after);
    const tempLost = Math.max(0, h.hp.tempBefore - h.hp.tempAfter);
    if (h.op.type === "damage" && !p.companion) {
      taken.total += lost + tempLost;
      taken.temp += tempLost;
      if (lost + tempLost > 0) taken.hits++;
      taken.biggest = Math.max(taken.biggest, lost + tempLost);
    }
    if (h.hp.after > h.hp.before && !p.companion) healed.self += h.hp.after - h.hp.before;
    if (h.hp.tempAfter > h.hp.tempBefore) healed.tempGained += h.hp.tempAfter - h.hp.tempBefore;
    taken.lowest = Math.min(taken.lowest, h.hp.after);
    if (h.hp.after === 0) taken.down = true;
  }
  if (taken.lowest === Infinity) taken.lowest = end.hp.current;
  for (const x of party.filter((y) => inFight(y.at))) {
    const had = healed.party.find((y) => y.name === x.name);
    if (had) had.amount += x.amount;
    else healed.party.push({ name: x.name, amount: x.amount });
  }

  // What was spent: spells, features, resources, items, ammunition; what was summoned.
  const spells: CombatSummary["spells"] = [];
  const used: { label: string; count: number }[] = [];
  const items: { label: string; count: number }[] = [];
  const ammo: { label: string; count: number }[] = [];
  const summoned: string[] = [];
  const spellName = (id: string) => sheet.spells.find((s) => s.id === id)?.name ?? reg.find(id, "spell")?.name ?? id.replace(/^[a-z]+:/, "").replace(/-/g, " ");
  const itemName = (instanceId: string, notes: string[]) => {
    const inst = end.inventory.find((i) => i.id === instanceId);
    if (inst) return inst.name ?? reg.find(inst.item, "item")?.name ?? inst.item;
    // Used up: its name is in the change's note ("Potion of Healing used: 0 left.").
    const m = notes.map((n) => /^(.+?) (?:used|given|shot)\b/.exec(n)?.[1]).find(Boolean);
    return m ?? "An item";
  };
  for (const h of fight) {
    const p = h.op.payload as Record<string, unknown>;
    switch (h.op.type) {
      case "castSpell": {
        const using = String(p.using ?? "");
        const how = using === "slot" ? "slot" : using === "pact" ? "pact slot" : using === "scroll" ? "scroll or object" : using === "charges" ? "item charges" : using === "ritual" ? "ritual" : using === "none" ? "" : using === "free" ? "free use" : using === "extra" ? "without a slot" : using;
        const name = spellName(String(p.spell));
        const level = Number(p.level ?? 0);
        const had = spells.find((s) => s.name === name && s.level === level && s.how === how);
        if (had) had.count++;
        else spells.push({ name, level, how, count: 1 });
        break;
      }
      case "useAction": {
        const a = sheet.actions.find((x) => x.id === p.action);
        // Your turn's common actions (Dash, Dodge) aren't resources.
        if (a?.common) break;
        tally(used, a?.name ?? String(p.action).replace(/-/g, " "));
        break;
      }
      case "spendResource": {
        const r = sheet.resources.find((x) => x.id === p.resource);
        tally(used, r?.name ?? String(p.resource).replace(/-/g, " "), Number(p.amount ?? 1));
        break;
      }
      case "spendHitDie":
        tally(used, "Hit Dice");
        break;
      case "useItem":
        tally(items, itemName(String(p.instanceId), h.notes));
        break;
      case "useCharge":
        tally(items, `${itemName(String(p.instanceId), h.notes)} (charges)`, Number(p.amount ?? 1));
        break;
      case "useAmmo":
        tally(ammo, itemName(String(p.instanceId), h.notes), Number(p.amount ?? 1));
        break;
      case "summon": {
        const cr = (p.creatures as { creature: string; count: number }[] | undefined) ?? [];
        for (const x of cr) summoned.push(`${x.count > 1 ? `${x.count} × ` : ""}${reg.find(x.creature, "creature")?.name ?? x.creature}`);
        break;
      }
    }
  }

  // What's still on you: everything now, marked when it began in the fight.
  const fromFight = (id: string) => opIds.has(id) || [...opIds].some((o) => id.startsWith(o)) || fight.some((h) => h.op.type === "addEffect" && (h.op.payload as { instanceId?: string }).instanceId === id);
  const still = end.effects.map((e) => {
    const name = `${e.custom?.name ?? reg.find(reg.effectId(e.effect), "effect")?.name ?? e.effect}${e.choice ? `: ${e.choice}` : ""}${e.level ? ` (level ${e.level})` : ""}`;
    const left = roundsLeft(e);
    return { name, ...(left ? { left } : {}), fromFight: fromFight(e.id) };
  });
  const conc = end.concentration ? { name: end.concentration.name, ...(roundsLeft(end.concentration) ? { left: roundsLeft(end.concentration)! } : {}) } : undefined;
  const ds = end.deathSaves.successes || end.deathSaves.failures ? { successes: end.deathSaves.successes, failures: end.deathSaves.failures } : undefined;

  return {
    rounds,
    minutes: Math.max(0, Math.round((t1 - t0) / 60000)),
    dealt,
    attacks,
    saves,
    taken,
    healed,
    spells,
    used,
    items,
    ammo,
    summoned,
    still,
    ...(conc ? { concentration: conc } : {}),
    ...(ds ? { deathSaves: ds } : {}),
  };
}

const ordinal = (n: number) => (n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`);
const x = (n: number) => (n > 1 ? ` ×${n}` : "");

/** The summary as a note's text (Backstory notes): the same parts as the panel, in plain lines. */
export function summaryNote(s: CombatSummary): { title: string; body: string } {
  const lines: string[] = [];
  const top = [s.rounds ? `${s.rounds} ${s.rounds === 1 ? "turn" : "turns"} of yours` : "", s.minutes ? `${s.minutes} min at the table` : "", s.attacks.made ? `${s.attacks.made} attack ${s.attacks.made === 1 ? "roll" : "rolls"}${s.attacks.crits ? ` (${s.attacks.crits} critical)` : ""}${s.attacks.ones ? `, ${s.attacks.ones} natural 1${s.attacks.ones === 1 ? "" : "s"}` : ""}` : "", s.saves ? `${s.saves} ${s.saves === 1 ? "save" : "saves"}` : ""].filter(Boolean);
  if (top.length) lines.push(top.join(" · "));
  const types = Object.entries(s.dealt.byType).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  lines.push("", `Damage rolled: ${s.dealt.total}${types.length > 1 ? ` (${types.map(([t, n]) => `${n} ${t}`).join(", ")})` : ""}${s.dealt.rolls[0] ? `; biggest ${s.dealt.rolls[0].title} (${s.dealt.rolls[0].total})` : ""}`);
  lines.push(`Damage taken: ${s.taken.total ? `${s.taken.total} in ${s.taken.hits} ${s.taken.hits === 1 ? "hit" : "hits"}${s.taken.temp ? ` (${s.taken.temp} off temporary HP)` : ""}; biggest ${s.taken.biggest}; lowest ${s.taken.lowest} HP${s.taken.down ? "; went down to 0" : ""}` : "none"}`);
  const heal = [s.healed.self ? `${s.healed.self} on you` : "", s.healed.tempGained ? `${s.healed.tempGained} temporary HP gained` : "", ...s.healed.party.map((p) => `${p.amount} on ${p.name}`), s.healed.companions ? `${s.healed.companions} on companions` : ""].filter(Boolean);
  lines.push(`Healing: ${heal.length ? heal.join(", ") : "none"}`);
  if (s.spells.length) lines.push("", `Spells: ${s.spells.map((sp) => `${sp.name}${sp.level > 0 ? ` (${ordinal(sp.level)}${sp.how && sp.how !== "slot" ? `, ${sp.how}` : ""})` : ""}${x(sp.count)}`).join(", ")}`);
  const used = [...s.used.map((u) => `${u.label}${x(u.count)}`), ...s.items.map((u) => `${u.label}${x(u.count)}`), ...s.ammo.map((u) => `${u.label}: ${u.count} shot`)];
  if (used.length) lines.push(`Used: ${used.join(", ")}`);
  if (s.summoned.length) lines.push(`Summoned: ${s.summoned.join(", ")}`);
  const still = [...(s.concentration ? [`concentrating on ${s.concentration.name}${s.concentration.left ? ` (${s.concentration.left})` : ""}`] : []), ...s.still.filter((e) => e.fromFight).map((e) => `${e.name}${e.left ? ` (${e.left})` : ""}`)];
  if (still.length) lines.push(`Still on you from the fight: ${still.join(", ")}`);
  if (s.deathSaves) lines.push(`Death saves: ${s.deathSaves.successes} successes, ${s.deathSaves.failures} failures`);
  return { title: `Fight: ${s.dealt.total} damage rolled, ${s.taken.total} taken`, body: lines.join("\n") };
}
