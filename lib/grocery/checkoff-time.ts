/** A phone's clock this close to ours is trusted. The gap also includes network time. */
const TRUSTED_GAP_MS = 60_000;

/**
 * When a checkoff was really made, on our clock. A phone whose clock is wrong
 * still knows how long ago it was, so its clock error is taken out. Saves from
 * before phones recorded a time count as made now.
 */
export function checkoffTime(at: number | undefined, sentAt: number | undefined, now: number): string {
  if (at === undefined || sentAt === undefined) return new Date(now).toISOString();
  const gap = now - sentAt;
  const made = Math.abs(gap) <= TRUSTED_GAP_MS ? at : at + gap;
  return new Date(Math.max(0, Math.min(made, now))).toISOString();
}
