"use client";
import { useEffect, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import { listening, mark, note, observe, storedMeasurements } from "@/lib/diagnostics";

const Vitals = dynamic(() => import("./web-vitals").then((m) => m.Vitals), { ssr: false });
function enabled() {
  return storedMeasurements() !== null;
}
export function Measurements() {
  const active = useSyncExternalStore(observe, enabled, () => false);
  useEffect(() => {
    listening(active);
    if (!active) return;
    function click(e: MouseEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.button !== 0) return;
      mark("click");
      const link = e.target instanceof Element ? e.target.closest("a") : null;
      if (link && link.origin === location.origin && /^\/recipes\/[^/]+(\/cook)?$/.test(link.pathname))
        mark("recipe");
    }
    const error = () => note("page-error");
    document.addEventListener("click", click, true);
    window.addEventListener("error", error);
    window.addEventListener("unhandledrejection", error);
    return () => {
      document.removeEventListener("click", click, true);
      window.removeEventListener("error", error);
      window.removeEventListener("unhandledrejection", error);
      listening(false);
    };
  }, [active]);
  return active ? <Vitals /> : null;
}
