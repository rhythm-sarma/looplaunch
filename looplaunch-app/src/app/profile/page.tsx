import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SettingsView } from "@/components/profile/SettingsView";
import { getCurrentUser, getTokenUser } from "@/lib/auth/supabase-server";
import { profileOf } from "@/lib/auth/profile";
import { getCalendarSettings } from "@/lib/calendar/service";
import { getPlanEmail } from "@/lib/plan-email/service";

export const metadata: Metadata = { title: "Settings", robots: { index: false } };

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ calendar?: string | string[] }> }) {
  // The login token says who it is straight away, so the rest loads together. Supabase is still
  // asked for the account itself: only it knows about an email change waiting to be confirmed.
  const signedIn = await getTokenUser();
  if (!signedIn) redirect("/login?next=/profile");

  const [{ calendar: notice }, user, planEmail, calendar] = await Promise.all([
    searchParams,
    getCurrentUser(),
    getPlanEmail(signedIn.id),
    getCalendarSettings(signedIn.id),
  ]);
  if (!user) redirect("/login?next=/profile");

  return (
    <SettingsView
      profile={profileOf(user)}
      pendingEmail={user.new_email}
      planEmail={planEmail}
      calendar={calendar}
      calendarNotice={typeof notice === "string" ? notice : undefined}
    />
  );
}
