import { keyFor, type Session } from "./cooking-session";
import { dependencies, identify, resolveFlow, type Action } from "./flow";

export type Scheduled = {
  dish: string;
  title: string;
  id: string;
  action: Action;
  start: number;
  end: number;
  handsUntil: number;
  gear: string[];
};
type Job = Omit<Scheduled, "start" | "end" | "handsUntil"> & {
  duration: number;
  setup: number;
  waitsFor: Set<string>;
  next: Set<string>;
};

function equipment(input: string) {
  return [
    ...new Set(
      input
        .split(",")
        .map((item) => item.trim().toLowerCase().replace(/\s+/g, " "))
        .filter((item) => item && item !== "none"),
    ),
  ];
}
function conflicts(a: number, b: number, start: number, end: number) {
  return a < end && b > start;
}

// Work back from the serving time. A dependency always finishes before its
// consumer. Reserve each named tool across dishes in a consistent order so
// a pot is not taken by the other dish between browning and simmering.
export function serveTogether(
  sessions: Session[],
  time: string,
): { issues: string[]; schedule: Scheduled[] } {
  const jobs = new Map<string, Job>();
  const issues: string[] = [];
  const serving = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!serving) return { issues: ["Choose a serving time."], schedule: [] };
  const target = Number(serving[1]) * 3600 + Number(serving[2]) * 60;
  const dishes = [...sessions].sort((a, b) => keyFor(a).localeCompare(keyFor(b)));
  if (!dishes.length || dishes.length > 2) return { issues: ["Pin up to two recipes."], schedule: [] };
  for (const dish of dishes) {
    const { recipe } = dish;
    const map = resolveFlow(
      recipe.flow_json,
      identify(recipe.ingredients_json, "i"),
      identify(recipe.steps_json, "s"),
      dish.batch / recipe.servings,
    );
    if (!map.ready) {
      issues.push(recipe.name + " · Review the Flow first.");
      continue;
    }
    const prefix = keyFor(dish) + "/";
    const unknown = map.actions.filter(
      (a) =>
        !a.minutes ||
        !Number.isFinite(a.minutes) ||
        a.minutes <= 0 ||
        a.minutes > 10080 ||
        !a.equipment?.trim() ||
        (a.equipment.toLowerCase().trim() !== "none" && !equipment(a.equipment).length) ||
        typeof a.unattended !== "boolean",
    );
    if (unknown.length) {
      issues.push(
        recipe.name +
          " · Confirm minutes, equipment and attention for step" +
          (unknown.length > 1 ? "s " : " ") +
          unknown.map((a) => a.number).join(", ") +
          ".",
      );
      continue;
    }
    for (const action of map.actions) {
      const duration = Math.ceil(action.minutes! * 60);
      const id = prefix + action.id;
      jobs.set(id, {
        id,
        dish: keyFor(dish),
        title: recipe.name,
        action,
        duration,
        setup: action.unattended ? Math.min(60, duration) : duration,
        gear: equipment(action.equipment!),
        waitsFor: new Set(dependencies(action).map((id) => prefix + id)),
        next: new Set(),
      });
    }
  }
  if (issues.length) return { issues, schedule: [] };
  const all = [...jobs.values()];
  for (const node of all) {
    for (const other of all) {
      if (node.dish.localeCompare(other.dish) < 0 && node.gear.some((g) => other.gear.includes(g)))
        node.waitsFor.add(other.id);
    }
    for (const id of node.waitsFor) jobs.get(id)!.next.add(node.id);
  }
  const schedule: Scheduled[] = [];
  const completed = new Map<string, Scheduled>();
  const due = new Map(all.map((job) => [job.id, target]));
  while (completed.size < all.length) {
    const ready = all.filter((j) => !completed.has(j.id) && !j.next.size);
    if (!ready.length) return { issues: ["Review the step order and equipment."], schedule: [] };
    ready.sort((a, b) => due.get(b.id)! - due.get(a.id)! || b.setup - a.setup || b.duration - a.duration);
    const job = ready[0];
    let end = due.get(job.id)!;
    // Every move is strictly earlier. Single cook, named equipment and setup
    // time for unattended actions all block their respective intervals.
    const sorted = [...schedule].sort((a, b) => b.start - a.start);
    for (const slot of sorted) {
      const start = end - job.duration;
      if (
        (slot.gear.some((g) => job.gear.includes(g)) && conflicts(start, end, slot.start, slot.end)) ||
        conflicts(start, start + job.setup, slot.start, slot.handsUntil)
      )
        end = slot.start;
    }
    const start = end - job.duration;
    const result = {
      id: job.id,
      dish: job.dish,
      title: job.title,
      gear: job.gear,
      action: job.action,
      start,
      end,
      handsUntil: start + job.setup,
    };
    for (const previous of job.waitsFor) {
      jobs.get(previous)!.next.delete(job.id);
      due.set(previous, Math.min(due.get(previous)!, start));
    }
    schedule.push(result);
    completed.set(job.id, result);
  }
  return { schedule: schedule.sort((a, b) => a.start - b.start), issues };
}
export function servingClock(time: number) {
  const offset = Math.floor(time / 86400);
  const clock = time - 86400 * offset;
  const digits = (value: number) => String(Math.floor(value)).padStart(2, "0");
  const text =
    digits(clock / 3600) + ":" + digits((clock % 3600) / 60) + (clock % 60 ? ":" + digits(clock % 60) : "");
  return text + (offset === -1 ? " · previous day" : offset < 0 ? " · " + -offset + " days earlier" : "");
}
