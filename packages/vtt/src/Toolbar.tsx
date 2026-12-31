import { useState, type ReactNode } from "react";

/** Drawn on a 24 by 24 square, by lines. */
const ICONS = {
  ruler: <path d="M3 16.5 16.5 3 21 7.5 7.5 21ZM7 12.5l2 2M10 9.500l2.500 2.500M13 6.500l2 2" />,
  areas: <path d="M3 12 19 4.500a14 14 0 0 1 0 15ZM11 8.500v7" />,
  tokens: <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 7.500a2.700 2.700 0 1 0 0 5.400 2.700 2.700 0 0 0 0-5.400ZM6.800 18.800a5.600 5.600 0 0 1 10.400 0" />,
  cover: <path d="M4 4h16v16H4ZM4 14 14 4M4 20 20 4M10 20 20 10" />,
  walls: <path d="M3 5h18v14H3ZM3 9.700h18M3 14.300h18M9 5v4.700M15 9.700v4.600M9 14.300V19" />,
  vision: <path d="M2 12s3.600-6.500 10-6.500S22 12 22 12s-3.600 6.500-10 6.500S2 12 2 12ZM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z" />,
  heights: <path d="M2.500 19.500c3-1 4-12 9.500-12s6.500 11 9.500 12ZM7.500 19.500c1.500-1 2-6 4.500-6s3 5 4.500 6" />,
  lights: <path d="M12 2.500c1 3.500 5 5.500 5 10.500a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 2.500 1.500 2.500C11.500 8 10.500 5 12 2.500ZM9 21.500h6" />,
  grid: <path d="M4 4h16v16H4ZM9.300 4v16M14.700 4v16M4 9.300h16M4 14.700h16" />,
  handouts: <path d="M6 3h9l4 4v14H6ZM15 3v4h4M9.500 11.500h6M9.500 15.500h6" />,
  screen: <path d="M3 4.500h18v11.500H3ZM12 16v4M8 20.500h8" />,
  show: <path d="M7 4.500 19 12 7 19.500Z" />,
  fit: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  effects: <path d="M12 3l1.900 6.100L20 11l-6.100 1.900L12 19l-1.900-6.100L4 11l6.100-1.900ZM19 15.500v5M16.500 18h5" />,
  full: <path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7" />,
  prepare: <path d="M4 20l1-4.500L16.500 4 20 7.500 8.500 19ZM14 6.500l3.500 3.500" />,
  fold: <path d="M14.500 6 9 12l5.500 6" />,
} satisfies Record<string, ReactNode>;
export type Icon = keyof typeof ICONS;

export interface ToolButton {
  icon: Icon;
  text: string;
  /** Its key, as on the keyboard. */
  key?: string;
  title?: string;
  /** Its panel is open. */
  open?: boolean;
  act: () => void;
}
export function Tool({ icon, text, title, open, act, on, letter }: { icon: Icon; text: string; title?: string | undefined; open?: boolean | undefined; /** Switched on. */ on?: boolean | undefined; letter?: string | undefined; act: () => void }) {
  return (
    <button type="button" className={on === undefined ? "tool" : "tool show"} {...(open === undefined ? {} : { "aria-expanded": open })} {...(on === undefined ? {} : { "aria-pressed": on })} title={`${title ?? text}${letter ? ` (${letter})` : ""}`} onClick={act}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        {ICONS[icon]}
      </svg>
      <span>{text}</span>
    </button>
  );
}

const keptAs = (fighting: boolean) => `tabletop-prepare-${fighting ? "fight" : "calm"}`;
const kept = (fighting: boolean) => {
  try {
    return (localStorage.getItem(keptAs(fighting)) ?? (fighting ? "shut" : "open")) === "open";
  } catch {
    return !fighting;
  }
};
/**
 * The DM's tools, in the order of use: what one plays with, what prepares a scene, what the players get. Preparing
 * folds away: by itself in a fight, and as the DM last left it (in a fight and out of one, each by itself).
 */
export function Toolbar({ zoom, by, fit, show, play, prepare, players, effects, full, fullscreen, fighting }: { /** Spells and blows seen on the map. */ effects: { on: boolean; act: () => void };  zoom: number; by: (f: number) => void; fit: () => void; /** The scene is on the players' table (none: not known yet). */ show?: { on: boolean; act: () => void } | undefined; play: ToolButton[]; prepare: ToolButton[]; players: ToolButton[]; full: boolean; fullscreen: () => void; fighting: boolean }) {
  const [open, setOpen] = useState({ true: kept(true), false: kept(false) });
  const side = String(fighting) as "true" | "false";
  const fold = (to: boolean) => {
    setOpen((was) => ({ ...was, [side]: to }));
    try {
      localStorage.setItem(keptAs(fighting), to ? "open" : "shut");
    } catch {
      /* not remembered, no more */
    }
  };
  // One of them in hand is never hidden.
  const unfolded = open[side] || prepare.some((t) => t.open);
  const group = (name: string, all: ToolButton[], more?: ReactNode) => (
    <div className="tools" role="group" aria-label={name}>
      {more}
      {all.map((t) => (
        <Tool key={t.icon} icon={t.icon} text={t.text} title={t.title} letter={t.key} open={!!t.open} act={t.act} />
      ))}
    </div>
  );
  return (
    <div className="bar right toolbar">
      {group("Play", play)}
      {unfolded ? (
        group(
          "Prepare the scene",
          prepare,
          <button type="button" className="fold" aria-expanded="true" aria-label="Fold away what prepares a scene" title="Fold these away" onClick={() => fold(false)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {ICONS.fold}
            </svg>
          </button>,
        )
      ) : (
        <div className="tools" role="group" aria-label="Prepare the scene">
          <Tool icon="prepare" text="Prepare" title="Cover, walls, vision, heights, lights, grid" open={false} act={() => fold(true)} />
        </div>
      )}
      {group("For the players", players, show && <Tool icon="show" text={show.on ? "On show" : "Show"} title={show.on ? "Players see this scene. Click to take it off their table." : "Put this scene on the players' table"} on={show.on} act={show.act} />)}
      <div className="tools" role="group" aria-label="The view">
        <button type="button" aria-label="Zoom out" title="Zoom out (−)" onClick={() => by(0.8)}>
          −
        </button>
        <span className="zoom">{zoom}%</span>
        <button type="button" aria-label="Zoom in" title="Zoom in (+)" onClick={() => by(1.25)}>
          +
        </button>
        <Tool icon="fit" text="Whole map" title="Show the whole map" letter="0" act={fit} />
        <Tool icon="effects" text="Effects" title={effects.on ? "Spells and attacks move on your map. Click for a still one." : "See spells and attacks move on your map"} on={effects.on} act={effects.act} />
        <Tool icon="full" text={full ? "Exit" : "Full"} title={full ? "Exit full screen" : "Full screen"} act={fullscreen} />
      </div>
    </div>
  );
}
