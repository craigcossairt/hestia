"use client";
import { useMemo, useState } from "react";
import { ArrowRight, Pin } from "lucide-react";
import { clockLabel, keyFor, parseSession, resumeLink, type Session } from "@/lib/recipes/cooking-session";
import { useCookTimer } from "@/lib/recipes/use-cook-timer";
import { saveSession, useSession } from "@/lib/recipes/use-session";
import { serveTogether, servingClock } from "@/lib/recipes/serve-time";

function OtherDish({ entry, select }: { entry: Session; select?: (key: string) => void }) {
  const { session, patch } = useSession(entry);
  const { timers } = useCookTimer(session, patch);
  const label = (
    <>
      <Pin size={16} className="shrink-0" />
      <span className="grow text-left">
        <strong>{entry.recipe.name}</strong>
        {entry.slot && (
          <span>
            {" "}
            · {entry.slot.date} {entry.slot.slot}
          </span>
        )}
        {timers.map((t) => (
          <span
            key={t.stepId}
            className={"block " + (t.remaining ? "" : "text-warm")}
            aria-live={t.remaining ? "off" : "polite"}
          >
            {t.name} · {t.remaining ? clockLabel(t.remaining) + (t.running ? "" : " paused") : "Done"}
          </span>
        ))}
      </span>
      <ArrowRight className="shrink-0" size={18} />
    </>
  );
  const style = "flex w-full min-h-11 items-center gap-2 text-sm text-ink-2 py-1";
  return select ? (
    <button className={style} onClick={() => select(keyFor(entry))}>
      {label}
    </button>
  ) : (
    <a className={style} href={resumeLink(entry)}>
      {label}
    </a>
  );
}
export function PinnedDishes({
  current,
  sessions,
  select,
}: {
  current: Session;
  sessions: Session[];
  select?: (key: string) => void;
}) {
  const pinned = useMemo(() => sessions.filter((s) => s.pinned).slice(0, 2), [sessions]);
  const here = keyFor(current);
  if (!pinned.length) return null;
  const other = pinned.filter((s) => keyFor(s) !== here);
  return (
    <aside aria-label="Pinned dishes" className="border-b border-ink-l pb-2 mb-3">
      {other.map((s) => (
        <OtherDish entry={s} key={keyFor(s)} select={select} />
      ))}
      {current.pinned &&
        (pinned.length === 2 ? (
          <DinnerTime sessions={pinned} />
        ) : (
          <p className="text-ink-3 text-sm py-1">
            Pinned ·{" "}
            {select
              ? "Open another saved and pinned dish to cook together."
              : "Pin a second recipe for a serving schedule and both sets of timers."}
          </p>
        ))}
    </aside>
  );
}
function DinnerTime({ sessions }: { sessions: Session[] }) {
  const [time, setTime] = useState(() => sessions.find((s) => s.serveAt)?.serveAt || "18:30");
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const result = useMemo(() => (open ? serveTogether(sessions, time) : null), [sessions, time, open]);
  function save(value: string) {
    setTime(value);
    setError("");
    for (const s of sessions) {
      const key = keyFor(s);
      try {
        const latest = parseSession(localStorage.getItem(key), s.ownerId, key);
        if (!latest || !latest.pinned || !saveSession(s.ownerId, key, { ...latest, serveAt: value })) {
          setError("Serving time didn’t save on this device.");
        }
      } catch {
        setError("Serving time didn’t save on this device.");
      }
    }
  }
  return (
    <details className="kitchen-details" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Cook together · Serve at {time || "…"}</summary>
      <label className="flex flex-wrap gap-3 items-center mb-2">
        Serve at
        <input
          aria-label="Serve at"
          type="time"
          className="kitchen-field"
          value={time}
          onChange={(e) => save(e.target.value)}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      {result?.issues.map((issue, i) => (
        <p className="py-1 text-warm" key={i}>
          {issue}
        </p>
      ))}
      {!!result?.schedule.length && (
        <>
          <p className="text-ink-2 text-sm">
            Estimate for one cook starting from scratch. Check batch sizes, heat-up time and tool names.
            Hands-free steps reserve the first minute for setup. Adjust for turning, stirring and doneness.
          </p>
          <ol className="my-2">
            {result.schedule.map((item) => (
              <li key={item.id} className="py-2 border-b border-ink-l">
                <span className="font-semibold text-accent">
                  {servingClock(item.start)} – {servingClock(item.end)}
                </span>
                <span className="block">
                  {item.action.number} · {item.action.title || item.action.text}
                </span>
                <span className="text-ink-3 text-sm">
                  {item.title}
                  {item.gear.length ? " · " + item.action.equipment : ""}
                  {item.action.unattended ? " · Hands free after setup" : ""}
                </span>
              </li>
            ))}
          </ol>
        </>
      )}
      {!!result?.issues.length && (
        <p className="text-sm text-ink-2 mt-2">
          Use Edit flow on the online recipe to confirm the timing of each step.
        </p>
      )}
    </details>
  );
}
