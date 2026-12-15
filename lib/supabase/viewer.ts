import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

// React discards this cache after the server render. Actions and API routes
// still authenticate independently and never use cached profile settings.
export const getViewer = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  // A transient auth outage must not erase a pending offline cook.
  const knownIdentity =
    !!user ||
    !error ||
    error.name === "AuthSessionMissingError" ||
    error.status === 401 ||
    error.status === 403;
  return { supabase, user, knownIdentity };
});

export const getAppearance = cache(async () => {
  const { supabase, user, knownIdentity } = await getViewer();
  if (!user) return { user, profile: null, knownIdentity };
  const { data: profile } = await supabase
    .from("profiles")
    .select("name,theme_mode,accent_preset,pin_inventory")
    .eq("id", user.id)
    .maybeSingle();
  return { user, profile, knownIdentity };
});
