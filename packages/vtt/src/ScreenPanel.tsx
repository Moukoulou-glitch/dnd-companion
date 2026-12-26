import type { BridgeCharacter } from "@dnd/vtt-contract";
import type { Screen } from "./shared/live";

/** The one screen the players share round a table: where it is, and whose eyes it sees through. */
export function ScreenPanel({ campaign, screen, characters, fighting, eyes, shown, set, close }: { campaign: string; screen: Screen; characters: BridgeCharacter[]; fighting: boolean; eyes: boolean; shown: boolean; set: (s: Screen) => void; close: () => void }) {
  const gone = screen.who !== "all" && !characters.some((c) => c.id === screen.who);
  return (
    <section className="panel" aria-label="Players' screen">
      <div className="panel-head">
        <h2>Players' screen</h2>
        <button className="plain" onClick={close}>
          Close
        </button>
      </div>
      <p>For playing round one table: a window of its own, to put on the screen the players look at. It shows what they may see, and nothing of yours.</p>
      <a className="btn block" href={`#/c/${campaign}/screen`} target="players-screen" rel="noreferrer">
        Open it in a new window
      </a>
      <p className="muted small">Drag the window to the other screen, then Full screen. Whatever you set here changes it at once. On that screen, the eye beside a name sees through that one, till the next turn.</p>
      {!shown && <p className="problem">Players don't see this scene now. Press Show to players.</p>}
      {!eyes && <p className="problem">Vision is off for this scene, so the screen shows all of the map.</p>}
      <label className="stack">
        <span>It sees through</span>
        <select className="field" value={gone ? "all" : screen.who} onChange={(e) => set({ ...screen, who: e.target.value })}>
          <option value="all">The whole party's eyes</option>
          {characters.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}'s eyes
            </option>
          ))}
        </select>
      </label>
      <label className="row check">
        <input type="checkbox" checked={screen.turn} onChange={(e) => set({ ...screen, turn: e.target.checked })} />
        <span>In a combat, through the eyes of whose turn it is{fighting && screen.turn ? " (now)" : ""}</span>
      </label>
      {screen.turn && (
        <label className="stack">
          <span>On a monster's turn</span>
          <select className="field" value={screen.monsters} onChange={(e) => set({ ...screen, monsters: e.target.value as Screen["monsters"] })}>
            <option value="last">Stay with the last character</option>
            <option value="own">The monster's own eyes, unless it's hidden</option>
            <option value="who">{screen.who === "all" || gone ? "The whole party's eyes" : `${characters.find((c) => c.id === screen.who)!.name}'s eyes`}</option>
          </select>
        </label>
      )}
    </section>
  );
}
