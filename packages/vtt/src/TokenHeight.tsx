import { HeightField } from "./HeightField";
import { feetText, over } from "./shared/ground";
import { HEIGHT_MAX, HEIGHT_MIN } from "./shared/table";

/** How high one is over the ground it's on: 0 stands on it, on a hill too. `set`: from the scene's own ground, as it's kept. */
export function TokenHeight({ token, set, label = "Over the ground (ft)" }: { token: { height?: number | undefined; ground?: number | undefined }; set: (height: number) => void; label?: string }) {
  const ground = token.ground ?? 0;
  return (
    <>
      <HeightField value={over(token)} set={(n) => set(Math.max(HEIGHT_MIN, Math.min(HEIGHT_MAX, n + ground)))} label={label} />
      {!!ground && <p className="muted small">The ground here is at {feetText(ground)}.</p>}
    </>
  );
}
