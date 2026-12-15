import { dependencies, type Action, type Allocation } from "./flow";

type Label = { allocation: Allocation } | { previous: Action; wait: boolean } | { start: true };
export type MergedCell =
  | { kind: "ingredient"; label: Label; columns: number; rows: number }
  | { kind: "method"; action: Action; columns: number; rows: number };
interface Tree {
  action: Action;
  children: (Tree | Label)[];
  depth: number;
  height: number;
}

// Lay out the dependency tree once. A second use of a prepared result gets
// a labelled reference, never another grocery row or a second expanded tree.
export function flowTable(actions: Action[]) {
  const map = new Map(actions.map((a) => [a.id, a]));
  const drawn = new Set<string>();
  function branch(action: Action): Tree {
    drawn.add(action.id);
    const children: (Tree | Label)[] = [];
    for (const id of dependencies(action)) {
      const previous = map.get(id);
      if (!previous || previous.number >= action.number) continue;
      if (drawn.has(id)) children.push({ previous, wait: !action.inputs.includes(id) });
      else children.push(branch(previous));
    }
    for (const allocation of action.allocations) children.push({ allocation });
    if (!children.length) children.push({ start: true });
    return {
      action,
      children,
      depth: 1 + Math.max(...children.map((x) => ("depth" in x ? x.depth : 0))),
      height: children.reduce((n, child) => n + ("height" in child ? child.height : 1), 0),
    };
  }
  if (!actions.length) return { rows: [], width: 0 };
  const root = branch(actions[actions.length - 1]);
  const rows: MergedCell[][] = Array.from({ length: root.height }, () => []);
  function layout(tree: Tree, row: number, available: number) {
    let cursor = row;
    for (const child of tree.children) {
      if ("action" in child) {
        layout(child, cursor, tree.depth - 1);
        cursor += child.height;
      } else {
        rows[cursor].push({ kind: "ingredient", label: child, columns: tree.depth, rows: 1 });
        cursor++;
      }
    }
    rows[row].push({
      kind: "method",
      action: tree.action,
      columns: available - tree.depth + 1,
      rows: tree.height,
    });
  }
  layout(root, 0, root.depth);
  return { rows, width: root.depth + 1 };
}
