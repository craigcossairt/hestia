/** Application authorization, independent of which Supabase login flow was used. */
export function isEmailAllowed(email: string | null | undefined, raw = process.env.SIGNUP_ALLOWLIST): boolean {
  const allowed = (raw ?? "").split(",").map((value) => value.trim().toLowerCase()).filter(Boolean);
  return allowed.length === 0 || Boolean(email && allowed.includes(email.trim().toLowerCase()));
}
