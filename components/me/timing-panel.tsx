"use client";
import { useState, useSyncExternalStore } from "react";
import { allowMeasurements, observe, parseSamples, storedMeasurements, summarize } from "@/lib/diagnostics";
export function TimingPanel() {
  const raw = useSyncExternalStore(observe, storedMeasurements, () => null);
  const [failed, setFailed] = useState(false);
  const on = raw !== null;
  const rows = summarize(parseSamples(raw));
  return (
    <details className="border-t border-ink-l pt-2">
      <summary className="min-h-11 py-3 cursor-pointer font-medium">
        Performance on this device{on ? " · On" : ""}
      </summary>
      <p className="text-sm text-ink-2">
        Keep up to 150 timing samples and error counts in this browser for kitchen trials. No recipe content,
        names, links or error messages are recorded. Nothing is sent. Turning this off or signing out clears
        the readings.
      </p>
      <label className="flex gap-2 items-center min-h-12">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => setFailed(!allowMeasurements(e.target.checked))}
        />{" "}
        Measure performance
      </label>
      {failed && <p role="alert">Couldn’t update local browser storage.</p>}
      {on &&
        (rows.length ? (
          <>
            <table className="text-sm w-full text-right tabular-nums">
              <thead>
                <tr>
                  <th className="text-left">Activity</th>
                  <th>Count</th>
                  <th>Median</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.name} className="border-t border-ink-l">
                    <th scope="row" className="text-left py-2 font-normal">
                      {r.name}
                    </th>
                    <td>{r.count}</td>
                    <td>{r.typical}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button className="kitchen-action mt-3" onClick={() => setFailed(!allowMeasurements(true))}>
              Clear readings
            </button>
          </>
        ) : (
          <p className="text-sm">Use Hestia or reload a recipe, then come back to see the timings.</p>
        ))}
    </details>
  );
}
