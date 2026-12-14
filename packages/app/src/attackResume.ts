import { createContext } from "react";

/**
 * L2: an attack that hit (the player said so, or the target's answer did) whose damage isn't rolled yet. Closing
 * its window keeps it: a bubble opens it again where it was, until the damage is rolled or the bubble dismissed.
 * The window's own state as it stood (opaque here: the roll window's stage, its target, its exchange, its options).
 */
export interface AttackResume {
  attackId: string;
  title: string;
  crit: boolean;
  /** It hit (the Hit button, or the answer); without: rolled, the answer still awaited (L4). */
  hit?: boolean;
  /** Who it was rolled against, while their answer is awaited. */
  against?: string;
  /** The roll window's state as it stood. */
  state: unknown;
}

/** What a panel gives the roll window inside it: where to start (a resumed attack), and where to say how it stands. */
export interface AttackResumeSlot {
  resume?: AttackResume;
  report: (r: AttackResume | null) => void;
}

export const AttackResumeContext = createContext<AttackResumeSlot | null>(null);
