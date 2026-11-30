"use client";

import { useT } from "@/lib/i18n/client";
import { exchangeLabel, type TerminalInstrument } from "@/lib/terminal-data";
import { instrumentFamily } from "@/lib/instrument-family";
import MobileDrumControl from "./MobileDrumControl";
import InstIcon from "./InstIcon";

const key = (i: TerminalInstrument) => `${i.source}:${i.dataTicker}`;
export default function MobileTickerWheel({ current, items, onPick, onSearch }: { current: TerminalInstrument; items: TerminalInstrument[]; onPick?: (i: TerminalInstrument) => void; onSearch: () => void }) {
  const { t } = useT();
  const list = items.some((i) => key(i) === key(current)) ? items : [current, ...items];
  return <MobileDrumControl ph="asset" current={key(current)} entries={list.map((i) => ({ id: key(i), label: i.ticker, icon: <InstIcon inst={i} size={22} /> }))}
    label={`${t("shell.symbol.searchTitle")}: ${current.ticker}`} onChange={(id) => { const inst = list.find((i) => key(i) === id); if (inst) onPick?.(inst); }} onTap={onSearch}
    allLabel={t("mobile.chart.selectInstrument")} onAll={onSearch}>
    <InstIcon inst={current} size={22} />
    <span className="mobile-symbol-name"><b className="current">{instrumentFamily(current)?.name ?? current.name}</b><small>{exchangeLabel(current.source)}</small></span>
  </MobileDrumControl>;
}
