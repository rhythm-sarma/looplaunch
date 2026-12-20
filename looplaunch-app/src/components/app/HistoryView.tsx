import Link from "next/link";
import { AppNav } from "@/components/app/AppNav";
import { PageTransition } from "@/components/app/PageTransition";
import { AnalysisRow } from "@/components/app/AnalysisRow";
import { HistoryList } from "@/components/app/HistoryList";
import { LoopyMascot } from "@/components/loopy/LoopyMascot";
import type { ProfileInfo } from "@/lib/auth/profile";
import type { SessionSummary } from "@/lib/intelligence/summary";

const NEW_BUTTON =
  "inline-flex items-center gap-2 h-10 px-5 rounded-full bg-ink text-page text-sm font-semibold hover:bg-strong active:scale-[0.98] transition shrink-0";

const EMPTY = (
  <section className="rounded-[20px] bg-surface p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center gap-5" aria-labelledby="empty-title">
    <LoopyMascot size={56} />
    <div className="flex-1 min-w-0">
      <h2 id="empty-title" className="text-[20px] font-semibold">
        No analyses yet
      </h2>
      <p className="mt-1 text-[14px] leading-6 text-soft">
        Give Loop Launch a website and the research runs. The finished analysis and its chat wait for you here.
      </p>
    </div>
    <Link href="/new" className={NEW_BUTTON}>
      Start an analysis
    </Link>
  </section>
);

/** Every analysis the user has run, newest first; each row reopens its chat. */
export function HistoryView({ profile, sessions }: { profile: ProfileInfo; sessions: SessionSummary[] }) {
  return (
    <PageTransition>
    <div className="min-h-svh bg-page text-ink">
      <AppNav profile={profile} active="history" />
      <main className="ll-page mx-auto max-w-[1148px] px-4 sm:px-6 pt-10 sm:pt-14 pb-20">
        <HistoryList
          empty={EMPTY}
          items={sessions.map((s) => ({ id: s.id, ready: s.status === "ready", row: <AnalysisRow session={s} detailed /> }))}
        />
      </main>
    </div>
    </PageTransition>
  );
}
