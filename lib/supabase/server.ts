import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { AuthError } from "@supabase/supabase-js";
import { isEmailAllowed } from "@/lib/auth/allowlist";

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
}

export async function createClient() {
  const cookieStore = await cookies();
  const client = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            );
          } catch {
            // Called from a Server Component — middleware refreshes the session instead.
          }
        },
      },
    },
  );
  const getUser = client.auth.getUser.bind(client.auth);
  client.auth.getUser = async (...args: Parameters<typeof getUser>) => {
    const result = await getUser(...args);
    if (result.data.user && !isEmailAllowed(result.data.user.email)) {
      return { data: { user: null }, error: new AuthError("This household is private.", 403) };
    }
    return result;
  };
  return client;
}
