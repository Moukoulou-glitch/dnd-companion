import type { Operation } from "@dnd/schema";

/** What the DM did, in a few words for the player's toast: "Bless", "7 fire damage", "healed 5". */
export function describeDmOp(op: Pick<Operation, "type" | "payload">, effectName: (id: string) => string | undefined, endedName?: (instanceId: string) => string | undefined): string {
  const p = op.payload as Record<string, unknown>;
  switch (op.type) {
    case "addEffect":
      return (p.custom as { name?: string } | undefined)?.name ?? effectName(String(p.effect)) ?? "an effect";
    case "removeEffect":
      return `${endedName?.(String(p.instanceId)) ?? "an effect"} ended`;
    case "damage":
      return `${p.amount}${p.damageType ? ` ${p.damageType}` : ""} damage`;
    case "heal":
      return `healed ${p.amount}`;
    case "addItem":
      return `gave ${Number(p.quantity ?? 1) > 1 ? `${p.quantity} × ` : ""}${p.name ?? "an item"}`;
    case "setTempHp":
      return `${p.amount} temporary HP`;
    case "setCalendar":
      return "the date";
    case "transform":
      // The form is named in the sheet's own note ("Polymorphed: Giant Toad…").
      return "";
    default:
      return "a change";
  }
}

/** "Your DM: Bless, 7 fire damage on Δέος." with what the sheet said about it (a concentration check). */
export function dmToast(name: string, ops: Pick<Operation, "type" | "payload">[], notes: string[], effectName: (id: string) => string | undefined, who = "Your DM", endedName?: (instanceId: string) => string | undefined): string {
  const what = ops.filter((o) => o.type !== "setCalendar").map((o) => describeDmOp(o, effectName, endedName)).filter(Boolean);
  const head = what.length ? `${who} → ${name}: ${what.join(", ")}.` : `${who} changed ${name}.`;
  return [head, ...notes.filter(Boolean)].join(" ");
}
