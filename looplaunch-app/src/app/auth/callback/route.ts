import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/auth/supabase-server";
import { safeNextPath } from "@/lib/auth/redirect";

/**
 * Google sign-in and password reset links come back here with a one-time code.
 * Swap it for a login cookie, then continue to `next`.
 *
 * Redirects are plain paths, so the browser stays on the address it used. On Render the server
 * sees itself as 0.0.0.0:10000, and a full address built from that is a dead page.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const code = searchParams.get("code");
  const next = safeNextPath(searchParams.get("next"));

  if (code) {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) redirect(next);
  }

  // A reset link fails when it has expired or was opened in a different browser.
  redirect(`/login?error=${next === "/reset-password" ? "reset" : "auth"}`);
}
