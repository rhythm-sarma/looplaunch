import type { IntelligenceSession } from "@/lib/intelligence/types";
import { getSignedInClaims } from "./supabase-server";

/**
 * Can the current request use this analysis?
 * Analyses with no owner stay open by session ID (anonymous use, as before).
 * Analyses with an owner only open for that owner.
 *
 * Reads the login token, which is checked here without calling Supabase: the analysis page asks
 * this every 1.5 seconds while the research runs.
 */
export async function canUseSession(session: IntelligenceSession): Promise<boolean> {
  if (!session.userId) return true;
  return (await getSignedInClaims())?.userId === session.userId;
}
