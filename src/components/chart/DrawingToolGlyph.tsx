import { DRAWING_GROUPS } from "@/lib/chart/drawings/tools";
import { CUR_GLYPHS, LINE_GLYPHS, RAIL_GLYPHS } from "./mac-glyph-data";
import MacSvg from "./MacSvg";
import { DrawIcon } from "./icons";

/** The same glyphs and group colours used by DrawingToolbar's existing flyouts. */
export default function DrawingToolGlyph({ id, group, size = 28 }: { id: string; group: string; size?: number }) {
  const g = DRAWING_GROUPS.find((item) => item.id === group);
  const index = g?.tools.findIndex((tool) => tool.id === id) ?? -1;
  const glyph = group === "cursors" ? CUR_GLYPHS[id] : group === "lines" ? LINE_GLYPHS[index] : undefined;
  if (glyph) return <MacSvg light={glyph[0]} stroke={glyph[1]} d={glyph[2]} fl={glyph[3]} size={size} />;
  const railKey = ({ cursors: "cursors", shapes: "rect", stamps: "stamps" } as Record<string, string>)[group] ?? group;
  const colour = (RAIL_GLYPHS[railKey] ?? RAIL_GLYPHS.lines)[1];
  return <span className="mobile-existing-glyph" style={{ color: colour, filter: `drop-shadow(0 2px 3px ${colour}55)` }}><DrawIcon id={id} size={size} /></span>;
}
