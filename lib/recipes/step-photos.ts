import type { Step } from "@/lib/types/database";

export function withStepPhotos(steps: Step[], photos: Array<{ id: string; step_id: string }> | null): Step[] {
  const urls = new Map(
    (photos ?? []).filter((p) => p.step_id).map((p) => [p.step_id, "/api/recipes/photos/" + p.id]),
  );
  return steps.map((s) => (s.id && urls.has(s.id) ? { ...s, photo_url: urls.get(s.id) } : s));
}
