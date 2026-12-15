"use client";
import dynamic from "next/dynamic";

/**
 * Recharts (~100 kB gzipped) loads only after the page is interactive, in its own chunk, so it never counts in a
 * route's First Load JS (performance rule B6). The placeholder keeps the chart's 280 px so nothing jumps.
 */
export const MonthlyChartLazy = dynamic(() => import("./monthly-chart").then((m) => m.MonthlyChart), {
  ssr: false,
  loading: () => <div className="chart-ph" aria-hidden />,
});
