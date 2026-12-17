// Urbsetrus — curated coasts (phase 8).
//
// Chosen by looking at aerials of seeds 1–30 (artifacts/screenshots/curate-*.png
// in the build journal). Each differs from the others in bay shape, islands, or
// river, and every one keeps the biome: ocean west, a bay that touches the west
// border, islands under 30 m, a quiet plain, a snowy spine, one river.
// Pure data — same module rules as the rest of src/sim (no DOM, no three).

export type CuratedMap = {
  /** stable slug, used as the panel's choice key */
  id: string;
  /** named from what the aerial actually shows */
  name: string;
  seed: number;
  /** one line: what you see from the hero camera */
  note: string;
};

export const MAPS: readonly CuratedMap[] = [
  {
    id: "saltwedge",
    name: "Saltwedge",
    seed: 1,
    note: "A plain laid down in a wedge to the sea, under a snow-shouldered point.",
  },
  {
    id: "notchwater",
    name: "Notchwater",
    seed: 10,
    note: "A deep notch of water cut into the plain; the land shelves east of it.",
  },
  {
    id: "herringholm",
    name: "Herringholm",
    seed: 19,
    note: "A low holm lies off the end of the point; the bay stands wide behind it.",
  },
  {
    id: "serpentreach",
    name: "Serpentreach",
    seed: 30,
    note: "The river coils the whole width of the plain to a shallow double bay.",
  },
];

/** The strongest of the four — see the journal: widest buildable wedge, and
 * the frame that survived review as the hero aerial. */
export const DEFAULT_MAP: CuratedMap = MAPS[0];

/** The curated coast with this seed, if any. */
export function mapForSeed(seed: number): CuratedMap | null {
  const s = seed >>> 0;
  for (const m of MAPS) if (m.seed === s) return m;
  return null;
}
