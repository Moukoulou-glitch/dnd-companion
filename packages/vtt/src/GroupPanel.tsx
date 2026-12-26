import { useEffect, useState } from "react";
import { Conditions, HurtForm } from "./HurtForm";
import { SentNote } from "./SentNote";
import type { CreatureFacts } from "./shared/numbers";
import type { Shown } from "./TokenLayer";
import type { Changes, Target } from "./useChanges";

const SHARES = [
  ["full", "Full", "All of it"],
  ["half", "½", "Half, rounded down (made the save)"],
  ["none", "0", "Nothing"],
  ["double", "×2", "Double (vulnerable)"],
] as const;
type Share = (typeof SHARES)[number][0];
const part = (n: number, s: Share) => (s === "half" ? Math.floor(n / 2) : s === "none" ? 0 : s === "double" ? n * 2 : n);

/** Several tokens selected: one amount to all, each with its share. */
export function GroupPanel({ tokens, changes, facts, one, close }: { tokens: Shown[]; changes: Changes; facts: (creatures: string[]) => Promise<Record<string, CreatureFacts>>; one: (id: string) => void; close: () => void }) {
  const [shares, setShares] = useState<Record<string, Share>>({});
  const [type, setType] = useState("");
  const [known, setKnown] = useState<Record<string, CreatureFacts>>({});
  const creatures = [...new Set(tokens.flatMap((t) => t.fighter?.creature ?? []))].join(" ");
  useEffect(() => {
    let gone = false;
    void facts(creatures.split(" ").filter(Boolean)).then((f) => !gone && setKnown(f));
    return () => void (gone = true);
  }, [creatures, facts]);
  const share = (id: string): Share => shares[id] ?? "full";
  const has = tokens.filter((t) => t.fighter || (t.character && t.numbers));
  const setAll = (s: Share) => setShares(Object.fromEntries(has.map((t) => [t.id, s])));
  /** A monster's own resistances aren't worked out for it: they're said, and the DM picks its share. */
  const hint = (t: Shown) => {
    const d = t.fighter && type ? (t.fighter.defenses ?? (t.fighter.creature ? known[t.fighter.creature] : undefined)) : undefined;
    if (!d) return undefined;
    const says = (list: string[], verb: string) => list.filter((x) => x.toLowerCase().includes(type)).map((x) => `${verb} ${x.toLowerCase()}`);
    return [...says(d.immune, "immune to"), ...says(d.resist, "resists"), ...says(d.vulnerable, "vulnerable to")].join("; ") || undefined;
  };
  const conditionsOf = (t: Shown) => t.fighter?.conditions ?? t.numbers?.conditions ?? [];
  const full = has.filter((t) => share(t.id) === "full");
  return (
    <section className="panel" aria-label={`${tokens.length} tokens selected`}>
      <div className="panel-head">
        <h2>{tokens.length} selected</h2>
        <button className="plain" onClick={close}>
          Close
        </button>
      </div>
      {has.length === 0 ? (
        <p>None of these has hit points here. Link them to a character, or to a monster of the combat.</p>
      ) : (
        <>
          <HurtForm
            typed
            onType={setType}
            act={async (h) => {
              const targets = has.flatMap((t): Target[] => {
                const amount = Math.min(5000, part(h.amount, share(t.id)));
                if (!amount) return [];
                if (t.fighter) return [{ name: t.name, monster: t.fighter, change: { do: h.do === "damage" ? "hurt" : h.do, key: t.fighter.key, amount } }];
                return [{ name: t.name, character: t.character!, change: { ...h, amount } }];
              });
              return targets.length > 0 && changes.act("many", targets);
            }}
          />
          <div className="shares-all">
            <span className="muted small">Everyone:</span>
            {SHARES.slice(0, 3).map(([s, text, title]) => (
              <button key={s} type="button" className="chip" title={title} onClick={() => setAll(s)}>
                {text}
              </button>
            ))}
          </div>
          <ul className="shares">
            {tokens.map((t) => (
              <li key={t.id}>
                <div className="grow">
                  <button className="link" title="Only this one" onClick={() => one(t.id)}>
                    {t.name}
                  </button>
                  <span className="muted small">{t.fighter ? `${t.fighter.hp}/${t.fighter.maxHp}` : t.character && t.numbers ? `${t.numbers.hp}/${t.numbers.max}` : "no hit points here"}</span>
                  {hint(t) && <span className="hint small">{hint(t)}</span>}
                </div>
                {has.includes(t) && (
                  <span className="share" role="radiogroup" aria-label={`${t.name} takes`}>
                    {SHARES.map(([s, text, title]) => (
                      <button key={s} type="button" role="radio" aria-checked={share(t.id) === s} aria-label={title} title={title} onClick={() => setShares({ ...shares, [t.id]: s })}>
                        {text}
                      </button>
                    ))}
                  </span>
                )}
              </li>
            ))}
          </ul>
          <SentNote changes={changes} on="many" />
          <Conditions
            on={full.length ? conditionsOf(full[0]!).filter((c) => full.every((t) => conditionsOf(t).includes(c))) : []}
            busy={!full.length}
            set={(name, on) =>
              void changes.act(
                "many",
                full.filter((t) => conditionsOf(t).includes(name) !== on).map((t): Target => (t.fighter ? { name: t.name, monster: t.fighter, change: { do: "conditions", key: t.fighter.key, conditions: on ? [...conditionsOf(t), name] : conditionsOf(t).filter((x) => x !== name) } } : { name: t.name, character: t.character!, change: { do: "condition", name, on } })),
              )
            }
          />
          <p className="muted small">Conditions go to those marked Full. A character's own resistances are worked out by their sheet; for monsters, mark their share. Shift and click adds a token, or takes it out.</p>
        </>
      )}
    </section>
  );
}
