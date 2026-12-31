import { useState } from "react";

const KEPT = "tabletop-effects";
/** Whether this person sees spells and blows move on their map: yes, till they switch them off; remembered in this browser. */
export function useFxShown(): [boolean, (on: boolean) => void] {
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
