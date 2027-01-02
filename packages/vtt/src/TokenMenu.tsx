import { over } from "./shared/ground";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { dmName } from "@dnd/vtt-contract";
import { TokenHeight } from "./TokenHeight";
import { Conditions, HurtForm, type Hurt } from "./HurtForm";
import { named } from "./RulerPanel";
import { SentNote } from "./SentNote";
import type { TokenChange } from "./shared/table";
import type { Marks } from "./shared/turns";
import type { Shown } from "./TokenLayer";
import { TurnChips } from "./TurnChips";
import type { Changes, Target } from "./useChanges";

export interface MenuAt {
  id: string;
  x: number;
  y: number;
}
/**
 * A right click on a token: what's done most in play, by the pointer. The amount has the keyboard: a number and Enter
 * is damage. `group`: a click on one of several selected is about them all.
 */
export function TokenMenu({ at, token, group, here, marks, changes, change, fall, faces, sheet, push, open, other, close }: { /** To push or pull it, or all of them. */ push?: ReactNode; /** Its sheet or stat block, in the companion's window. */ sheet?: { what: string; open: () => void } | undefined; /** The pictures it may wear, to pick from. */ faces?: ReactNode; at: MenuAt; token: Shown; group: Shown[]; /** Who else is in the same place. */ here: Shown[]; marks: Marks | undefined; changes: Changes; change: (id: string, c: TokenChange) => void; /** It fell so many feet. */ fall: (id: string, feet: number) => void; /** All there is about it, in its panel. */ open: () => void; other: (id: string) => void; close: () => void }) {
  const box = useRef<HTMLElement>(null);
  const [place, setPlace] = useState({ left: at.x, top: at.y });
  // By the pointer, and whole on the screen, also when it grows.
  useLayoutEffect(() => {
    const el = box.current!;
    const fit = () => setPlace({ left: Math.max(8, Math.min(at.x + 6, window.innerWidth - el.offsetWidth - 8)), top: Math.max(8, Math.min(at.y + 6, window.innerHeight - el.offsetHeight - 8)) });
    fit();
    const sizes = new ResizeObserver(fit);
    sizes.observe(el);
    return () => sizes.disconnect();
  }, [at]);
  useEffect(() => {
    (box.current!.querySelector<HTMLElement>(".hurt input") ?? box.current!.querySelector<HTMLElement>("button"))?.focus();
  }, [at]);
  const shut = useRef(close);
  shut.current = close;
  useEffect(() => {
    // The press that closes it still does what it does.
    const press = (e: Event) => !box.current?.contains(e.target as Node) && shut.current();
    window.addEventListener("pointerdown", press, true);
    window.addEventListener("wheel", press, true);
    return () => {
      window.removeEventListener("pointerdown", press, true);
      window.removeEventListener("wheel", press, true);
    };
  }, []);
  const all = group.length > 1 ? group : [token];
  const f = token.fighter;
  const n = token.character ? token.numbers : undefined;
  const on = f?.key ?? token.character ?? "";
  const name = f ? dmName(f, f.name) : token.name;
  const conditions = f?.conditions ?? n?.conditions ?? [];
  const one = all.length === 1 && (f || n);
  const target = (what: Hurt): Target => (f ? { name, monster: f, change: { do: what.do === "damage" ? "hurt" : what.do, key: f.key, amount: what.amount } } : { name, character: token.character!, change: what });
  const unseen = all.every((t) => t.hidden);
  return (
    <section ref={box} className="menu" style={place} role="dialog" aria-label={all.length > 1 ? `${all.length} tokens` : token.name}>
      <div className="menu-head">
        <strong className="grow">{all.length > 1 ? `${all.length} selected` : name}</strong>
        {one && (
          <span className="muted small">
            {f ? `${f.hp}${f.temp ? ` + ${f.temp}` : ""} / ${f.maxHp}` : `${n!.hp}${n!.temp ? ` + ${n!.temp}` : ""} / ${n!.max}`} HP · AC {f ? f.ac : n!.ac}
          </span>
        )}
      </div>
      {all.length === 1 && here.length > 0 && (
        <div className="chips" role="group" aria-label="In the same place">
          {here.map((t) => (
            <button key={t.id} type="button" className="chip" onClick={() => other(t.id)}>
              {named(t)}
            </button>
          ))}
        </div>
      )}
      {one && (
        <>
          <HurtForm typed={!f} act={(h) => changes.act(on, [target(h)])} />
          <SentNote changes={changes} on={on} />
          {marks && <TurnChips marks={marks} use={(kind, used) => void changes.act(on, [f ? { name, monster: f, change: { do: "used", key: f.key, what: kind, used } } : { name, character: token.character!, change: { do: "use", kind, used } }])} />}
          <Conditions on={conditions} set={(c, to) => void changes.act(on, [f ? { name, monster: f, change: { do: "conditions", key: f.key, conditions: to ? [...conditions, c] : conditions.filter((x) => x !== c) } } : { name, character: token.character!, change: { do: "condition", name: c, on: to } }])} />
        </>
      )}
      {all.length === 1 && faces}
      {all.length === 1 && <TokenHeight token={token} set={(height) => change(token.id, { height })} />}
      {one && over(token) >= 10 && (
        <button type="button" className="plain" title="Down to the ground, with its damage" onClick={() => (fall(token.id, over(token)), change(token.id, { height: token.ground ?? 0 }), close())}>
          It falls {over(token)} ft
        </button>
      )}
      {push}
      <div className="menu-do">
        <button type="button" className="plain" onClick={() => (all.forEach((t) => change(t.id, { hidden: !unseen })), close())}>
          {unseen ? "Reveal" : "Hide"}
          {all.length > 1 ? " all" : ""}
        </button>
        {all.length === 1 && sheet && (
          <button type="button" className="plain" title="Also Shift and a double click on its token" onClick={() => (sheet.open(), close())}>
            {sheet.what}
          </button>
        )}
        {all.length === 1 && (
          <button type="button" className="plain" onClick={open}>
            All about it
          </button>
        )}
      </div>
    </section>
  );
}
