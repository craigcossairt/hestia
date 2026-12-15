"use client";
import { useReportWebVitals } from "next/web-vitals";
import { note, validMetric } from "@/lib/diagnostics";
function sample({ name, value }: { name: string; value: number }) {
  if (["TTFB", "CLS", "INP", "FCP", "LCP"].includes(name) && validMetric(name)) note(name, value);
}
export function Vitals() {
  useReportWebVitals(sample);
  return null;
}
