import { useEffect, useState } from "react";
import { AdminApi, type AdminCampaign, type CampaignClock } from "../cloud";
import { calendarName, formatWorld, fromDate, hoursPerDay, MITHIOLOGIO, toDate } from "../calendar";
import { fileOf } from "../useCharacters";
import { DatePicker } from "./BackstoryTab";
import { CampaignSessions } from "./Sessions";

const api = new AdminApi();

/**
 * The DM's campaign clocks: one in-world date and calendar per Campaign tag. Every character tagged with
 * the campaign takes it (on the players' phones within a sync) and can't move it; rests don't either.
 */
export function CampaignClocks({ onChanged }: { onChanged?: () => void }) {
  const [list, setList] = useState<AdminCampaign[] | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [setting, setSetting] = useState<string | null>(null);
  const [starting, setStarting] = useState<{ name: string; from: string } | null>(null);
  /** Starting at a date picked by hand: on which calendar. */
  const [manualKind, setManualKind] = useState<"normal" | "mithiologio">("mithiologio");

  const load = async () => {
    const r = await api.campaigns();
    if ("error" in r) return setMsg({ text: r.error, bad: true });
    setList(r.campaigns);
  };
  useEffect(() => {
    void load();
  }, []);

  const save = async (name: string, clock: CampaignClock, said: string) => {
    setBusy(true);
    const r = await api.setClock(name, clock);
    setBusy(false);
    if ("error" in r) return setMsg({ text: r.error, bad: true });
    setMsg({ text: `${name}: ${said}` });
    await load();
    onChanged?.();
  };

  /** A new clock, starting from a character's own date and calendar, or the Mithiologio's start. */
  const start = async (name: string, from: string) => {
    if (from === "mithiologio") return save(name, { kind: "mithiologio", minutes: fromDate(MITHIOLOGIO.start, "mithiologio") }, "the clock starts (Mithiologio).");
    if (from === "normal") {
      const d = new Date();
      return save(name, { kind: "normal", minutes: fromDate({ year: d.getFullYear(), month: d.getMonth(), day: d.getDate(), hour: 12, minute: 0 }, "normal") }, "the clock starts (normal calendar).");
    }
    const r = await api.character(from);
    if ("error" in r) return setMsg({ text: r.error, bad: true });
    const cal = fileOf({ ...r.data, rolls: r.data.rolls ?? [] }).character.story.calendar;
    await save(name, { kind: cal.kind, ...(cal.kind === "custom" && cal.custom ? { custom: cal.custom } : {}), minutes: cal.minutes }, `the clock starts from ${r.name}'s date.`);
  };

  if (!list) return msg ? <p className="note danger-text">{msg.text}</p> : <p className="note">Loading the campaigns…</p>;
  return (
    <section className="campaign-clocks">
      <h3 className="level-head">Campaigns: sessions and clocks</h3>
      <p className="note">One date for every character with the same Campaign tag. Only you move it: players can't change it, and their rests don't move it.</p>
      {msg && <p className={`note${msg.bad ? " danger-text" : ""}`}>{msg.text}</p>}
      {!list.length && <p className="note">No Campaign tags yet: give characters one under Tags.</p>}
      <div className="group">
        {list.map((cp) => {
          const ck = cp.clock;
          const d = ck ? toDate(ck.minutes, ck.kind, ck.custom) : undefined;
          const perDay = ck ? hoursPerDay(ck.kind, ck.custom) * 60 : 1440;
          const move = (m: number, label: string) => ck && void save(cp.name, { ...ck, minutes: Math.max(0, ck.minutes + m) }, `${label}: ${formatWorld(Math.max(0, ck.minutes + m), ck.kind, ck.custom)}.`);
          return (
            <div className="row campaign-clock" key={cp.name}>
              <div className="row-main">
                <div className="row-title">{cp.name}</div>
                <div className="row-sub">{cp.characters.map((c) => c.name).join(", ") || "No characters tagged now"}</div>
                <CampaignSessions campaign={cp.name} members={cp.characters} {...(ck ? { clock: ck } : {})} />
                <label className="row check session-switch">
                  <input
                    type="checkbox"
                    checked={!!cp.active}
                    disabled={busy}
                    onChange={async () => {
                      setBusy(true);
                      const r = await api.setActive(cp.name, !cp.active);
                      setBusy(false);
                      if ("error" in r) return setMsg({ text: r.error, bad: true });
                      setMsg({ text: r.active ? `${cp.name} is in session: its characters can target each other.` : `${cp.name} is out of session: no targeting each other until you start it again.` });
                      await load();
                      onChanged?.();
                    }}
                  />
                  <div className="row-main">
                    <div className="row-title">{cp.active ? "In session" : "Not in session"}</div>
                    <div className="row-sub">Only in session can these characters heal, attack, give effects to or ask saves of each other.</div>
                  </div>
                </label>
                <label className="row check ff-switch">
                  <input
                    type="checkbox"
                    checked={cp.friendlyFire !== false}
                    disabled={busy}
                    onChange={async () => {
                      setBusy(true);
                      const r = await api.setFriendlyFire(cp.name, cp.friendlyFire === false);
                      setBusy(false);
                      if ("error" in r) return setMsg({ text: r.error, bad: true });
                      setMsg({ text: r.friendlyFire ? `Friendly fire on in ${cp.name}: players can attack each other and make each other save.` : `Friendly fire off in ${cp.name}: players can heal and buff each other, but not attack or harm each other.` });
                      await load();
                      onChanged?.();
                    }}
                  />
                  <div className="row-main">
                    <div className="row-title">{cp.friendlyFire !== false ? "Friendly fire on" : "Friendly fire off"}</div>
                    <div className="row-sub">{cp.friendlyFire !== false ? "Players can attack each other and use harmful spells and features on each other." : "Players can heal, buff and give items to each other, but not attack them or make them save against harm."}</div>
                  </div>
                </label>
                {ck && d ? (
                  <>
                    <div className="world-day">
                      {d.weekday}, {d.day} {d.monthName}, Year {d.year}
                      {d.era ? ` ${d.era}` : ""} · {String(d.hour).padStart(2, "0")}:{String(d.minute).padStart(2, "0")}
                    </div>
                    <div className="row-sub">{calendarName(ck.kind, ck.custom)}</div>
                    <div className="time-buttons">
                      <button className="chip" disabled={busy} onClick={() => move(-perDay, "A day back")}>−1 day</button>
                      <button className="chip" disabled={busy} onClick={() => move(-60, "An hour back")}>−1 h</button>
                      <button className="chip" disabled={busy} onClick={() => move(10, "10 minutes")}>+10 min</button>
                      <button className="chip" disabled={busy} onClick={() => move(60, "An hour")}>+1 h</button>
                      <button className="chip" disabled={busy} onClick={() => move(480, "8 hours")}>+8 h</button>
                      <button className="chip" disabled={busy} onClick={() => move(perDay, "A day")}>+1 day</button>
                    </div>
                    <div className="admin-row">
                      <button className="chip" onClick={() => setSetting(setting === cp.name ? null : cp.name)}>Set the date</button>
                      <button
                        className="chip danger-text"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          const r = await api.removeClock(cp.name);
                          setBusy(false);
                          if ("error" in r) return setMsg({ text: r.error, bad: true });
                          setMsg({ text: `${cp.name}: no campaign clock; each character keeps its own date again.` });
                          await load();
                          onChanged?.();
                        }}
                      >
                        Stop the clock
                      </button>
                    </div>
                    {setting === cp.name && (
                      <DatePicker
                        cal={{ kind: ck.kind, ...(ck.custom ? { custom: ck.custom } : {}), minutes: ck.minutes, followRests: false }}
                        initial={ck.minutes}
                        action="Set"
                        onSet={(m) => {
                          setSetting(null);
                          void save(cp.name, { ...ck, minutes: m }, `now ${formatWorld(m, ck.kind, ck.custom)}.`);
                        }}
                      />
                    )}
                  </>
                ) : (
                  <div className="admin-row">
                    <select
                      className="search"
                      aria-label="Start the clock from"
                      value={starting?.name === cp.name ? starting.from : ""}
                      onChange={(e) => setStarting({ name: cp.name, from: e.target.value })}
                      style={{ maxWidth: 260 }}
                    >
                      <option value="">Start the clock from…</option>
                      <option value="manual">A date I set</option>
                      {cp.characters.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}'s date and calendar
                        </option>
                      ))}
                      <option value="mithiologio">Mithiologio, at its start</option>
                      <option value="normal">Normal calendar, today</option>
                    </select>
                    {starting?.from !== "manual" || starting.name !== cp.name ? (
                      <button className="chip" disabled={busy || starting?.name !== cp.name || !starting.from} onClick={() => starting && void start(cp.name, starting.from)}>
                        Start
                      </button>
                    ) : null}
                  </div>
                )}
                {!ck && starting?.name === cp.name && starting.from === "manual" && (
                  <>
                    <div className="segmented" role="radiogroup" aria-label="Calendar" style={{ marginTop: 8 }}>
                      {(["mithiologio", "normal"] as const).map((k) => (
                        <button key={k} role="radio" aria-checked={manualKind === k} onClick={() => setManualKind(k)}>
                          {calendarName(k)}
                        </button>
                      ))}
                    </div>
                    <DatePicker
                      key={manualKind}
                      cal={{ kind: manualKind, minutes: 0, followRests: false }}
                      initial={manualKind === "mithiologio" ? fromDate(MITHIOLOGIO.start, "mithiologio") : fromDate({ year: new Date().getFullYear(), month: new Date().getMonth(), day: new Date().getDate(), hour: 12, minute: 0 }, "normal")}
                      action="Start the clock"
                      onSet={(m) => {
                        setStarting(null);
                        void save(cp.name, { kind: manualKind, minutes: m }, `the clock starts: ${formatWorld(m, manualKind)}.`);
                      }}
                    />
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
