/**
 * Supabase URL and publishable (anon) key for login.
 * The anon key is meant for the browser. Row-level security protects the data, not this key.
 */
/** False when NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY aren't set (login is then off). */
export function hasSupabaseAuthConfig(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

/** On the live site the login cookies only ever travel over https. (Local development has no https.) */
export const authCookieOptions = { secure: process.env.NODE_ENV === "production" };

export function supabaseAuthConfig(): { url: string; key: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY must be set for login.");
  }
  return { url, key };
}
