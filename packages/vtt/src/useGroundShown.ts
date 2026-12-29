import { useState } from "react";

const KEPT = "tabletop-heights";
/** Whether this person has the heights of the ground on their map: yes, till they put them away; remembered in this browser. */
export function useGroundShown(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => {
    try {
      return localStorage.getItem(KEPT) !== "off";
    } catch {
      return true;
    }
  });
  return [
    on,
    (to) => {
      setOn(to);
      try {
        localStorage.setItem(KEPT, to ? "on" : "off");
      } catch {
        /* not remembered, no more */
      }
    },
  ];
}
