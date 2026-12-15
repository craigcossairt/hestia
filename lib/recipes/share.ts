import { amount } from "./amount";
import type { Recipe } from "@/lib/types/database";

// Only public recipe fields. Escape punctuation that could turn a pasted
// ingredient into an image, a raw tag or a link in a Markdown consumer.
function plain(s: string) {
  return s
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[\\\x60*_{}[\]()<>!#|]/g, "\\$&");
}
export function shareRecipe(recipe: Recipe) {
  const output = [
    "# " + plain(recipe.name),
    "",
    [
      recipe.yield_confirmed ? "Serves " + recipe.servings : "Check yield",
      recipe.time_min ? recipe.time_min + " min" : "",
    ]
      .filter(Boolean)
      .join(" · "),
    "",
    "## Ingredients",
    "",
  ];
  let section: string | undefined;
  for (const item of recipe.ingredients_json) {
    if (item.section && item.section !== section) output.push("", "### " + plain(item.section), "");
    output.push("- " + plain(amount(item)) + " " + plain(item.name) + (item.optional ? " (optional)" : ""));
    section = item.section;
  }
  output.push("", "## Method", "");
  section = undefined;
  for (const [index, step] of recipe.steps_json.entries()) {
    if (step.section && step.section !== section) output.push("", "### " + plain(step.section), "");
    output.push(index + 1 + ". " + plain(step.text));
    section = step.section;
  }
  if (recipe.source_url) {
    try {
      const url = new URL(recipe.source_url);
      if (/^https?:$/.test(url.protocol) && !url.username && !url.password)
        output.push("", "Source · " + url.origin + url.pathname);
    } catch {
      /* A saved snippet may have no public URL. */
    }
  }
  return output.join("\n") + "\n";
}
export function downloadFile(file: Blob, filename: string) {
  const url = URL.createObjectURL(file),
    link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
