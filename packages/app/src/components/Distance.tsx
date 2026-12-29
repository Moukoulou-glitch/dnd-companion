import { farther, type Reach } from "../near";

/** E6: how far someone is on the map; marked when it doesn't reach them. */
export function Distance({ of, reach }: { of?: { feet: number; up?: number }; reach?: Reach }) {
  if (!of) return null;
  const far = farther(of.feet, reach);
  return (
    <span className={`away${far ? " far" : ""}`} title={far}>
      {of.feet} ft{of.up ? `, ${Math.abs(of.up)} ${of.up > 0 ? "up" : "down"}` : ""}
      {far ? " ⚠" : ""}
    </span>
  );
}
