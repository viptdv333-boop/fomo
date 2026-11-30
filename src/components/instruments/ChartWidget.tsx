"use client";

import dynamic from "next/dynamic";
import type { ChartSource } from "@/lib/terminal-data";
import { ensureMacFont } from "@/lib/chart/mac-skin";
import { useEffect } from "react";
import "@/components/chart/terminal-v3.css";
import "@/components/chart/terminal-mac.css";

export type DataSource = ChartSource;
const Chart = dynamic(() => import("@/components/chart/MultiChart"), { ssr: false });
export default function ChartWidget({ticker,source,name,height=500}: {ticker:string;source:DataSource;name?:string;height?:number}) {
  useEffect(ensureMacFont, []);
  return <div className="tv3 tvmac relative overflow-hidden" style={{height}}>
    <Chart ticker={ticker} source={source} name={name} />
  </div>;
}
