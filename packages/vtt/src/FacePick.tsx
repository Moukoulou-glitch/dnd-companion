import { imageUrl } from "./api";
import { MAIN } from "./shared/faces";
import type { TokenChange } from "./shared/table";
import type { Shown } from "./TokenLayer";
import type { FacesHand } from "./useFaces";

/** The pictures the DM keeps for a token in the companion: worn by themselves, or the one picked. */
export function FacePick({ campaign, token, faces, change }: { campaign: string; token: Shown; faces: FacesHand; change: (c: TokenChange) => void }) {
  const looks = faces.looksOf(token);
  if (!looks) return null;
  const { face } = token;
  // One given to the token here goes under them, and comes back when none fits.
  const base = face ? (face.by === "own" ? token.image : face.base) : token.image;
  const all = [...(looks.main ? [{ id: MAIN, name: "Its own", url: looks.main, when: null }] : []), ...looks.slots];
  return (
    <div className="faces" role="group" aria-label="Its picture">
      <button type="button" className="chip" aria-pressed={!face || face.by === "auto"} title="Its own, or the one for what's on now" onClick={() => change({ face: { by: "auto", slot: null, base } })}>
        By itself
      </button>
      {all.map((s) => {
        const image = faces.kept[s.url];
        return (
          <button key={s.id} type="button" className="face-pick" aria-pressed={face?.by === "hand" && face.slot === s.id} data-worn={face?.by === "auto" && face.slot === s.id} title={`${s.name}${s.when ? `: by itself while on: ${s.when}` : ""}. Click to keep this one on.`} onClick={() => change({ face: { by: "hand", slot: s.id, base } })}>
            <span className="face circle">{image ? <img src={imageUrl(campaign, image)} alt="" /> : s.name[0]}</span>
            <span>{s.name}</span>
          </button>
        );
      })}
    </div>
  );
}
