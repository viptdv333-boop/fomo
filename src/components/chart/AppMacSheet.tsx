"use client";

import type { ChartEngine } from "@/lib/chart/engine";
import type { DrawingsControllerLike } from "@/lib/chart/contracts";
import type { IndicatorsController } from "@/lib/chart/indicators/controller";
import MobileDrawingSheet from "./MobileDrawingSheet";
import IndicatorsDialog from "./IndicatorsDialog";

interface Props {
  seg: "tools" | "inds" | null;
  onSeg: (s: "tools" | "inds") => void;
  onClose: () => void;
  drawings: DrawingsControllerLike;
  indicators: IndicatorsController;
  getEngine: () => ChartEngine | null;
  onAddIndicator: () => void;
}

/** Both mobile entry points share the chart's existing controllers and catalog. */
export default function AppMacSheet({ seg, onClose, drawings, indicators }: Props) {
  if (seg === "tools") return <MobileDrawingSheet controller={drawings} onClose={onClose} />;
  if (seg === "inds") return <IndicatorsDialog controller={indicators} open onClose={onClose} />;
  return null;
}
