"use client";

import { useOptimistic, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { SettingsSection } from "@/components/profile/SettingsSection";
import { FIELD, LABEL, PRIMARY_INLINE, SECONDARY_INLINE } from "@/components/ui/fields";
import { PLAN_SEND_HOURS, hourLabel, type PlanEmailData, type PlanEmailStatus } from "@/lib/plan-email/plan";
import { longDate } from "@/lib/intelligence/start-date";
import { toast } from "@/lib/toast";

/** Settings → Daily plan email: where every plan email's "change the time or stop" link lands. */
export function PlanEmailSettings({ data, accountEmail }: { data: PlanEmailData; accountEmail: string }) {
  const router = useRouter();
  // A change shows at once. When it's done (or didn't work) the server's own answer takes over.
  const [sub, showSub] = useOptimistic(data.subscription);
  const [sendHour, setSendHour] = useState(sub?.sendHour ?? 8);
  const [busy, startChange] = useTransition();
  const [error, setError] = useState("");

  const hours = sub && !PLAN_SEND_HOURS.includes(sub.sendHour) ? [...PLAN_SEND_HOURS, sub.sendHour].sort((a, b) => a - b) : PLAN_SEND_HOURS;

  const post = async (path: string, body?: unknown) => {
    const res = await fetch(path, {
      method: "POST",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    return { ok: res.ok, error: json.error };
  };

  const change = (next: PlanEmailStatus | null, send: () => ReturnType<typeof post>, failed: string, done: () => void) => {
    setError("");
    startChange(async () => {
      showSub(next);
      const { ok, error: message } = await send().catch(() => ({ ok: false, error: undefined }));
      startChange(() => {
        if (!ok) return setError(message || failed);
        done();
        router.refresh();
      });
    });
  };

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sub) return;
    change({ ...sub, sendHour }, () => post("/api/plan-email/settings", { sendHour }), "Couldn't save. Please try again.", () =>
      toast("Time saved", { description: `Your next step arrives at ${hourLabel(sendHour)}.` })
    );
  };

  const stop = () =>
    change(null, () => post("/api/plan-email/stop"), "Couldn't stop them, so they're still on. Please try again.", () =>
      toast("Daily emails stopped", { description: "You won't get any more plan emails." })
    );

  const planLink = sub ? `/intelligence?session=${encodeURIComponent(sub.sessionId)}` : "/history";

  return (
    <SettingsSection
      id="settings-plan-email"
      title="Daily plan email"
      description="Each morning, that day's step of your 7-day plan with exactly how to do it: the steps, something ready to use, and how you know you're done."
    >
      {!data.available ? (
        <p className="text-[14px] leading-6 text-soft">Coming soon: get each day&apos;s step of your plan by email.</p>
      ) : !sub ? (
        <div>
          <p className="text-[14px] leading-6 text-soft max-w-[60ch]">
            Open one of your analyses, tap the menu at the top left, and choose <span className="text-ink">Email me each day&apos;s step</span>.
            Day 1 arrives straight away.
          </p>
          <Link href="/history" className={`${SECONDARY_INLINE} mt-4`}>
            Open History
          </Link>
        </div>
      ) : sub.status === "done" ? (
        <div>
          <p className="text-[14px] leading-6 text-soft">
            You got all {sub.totalSteps} steps of your plan for <span className="text-ink">{sub.company}</span>. Start again from any
            analysis&apos;s menu.
          </p>
          <Link href={planLink} className={`${SECONDARY_INLINE} mt-4`}>
            Open the plan
          </Link>
        </div>
      ) : (
        <form onSubmit={save}>
          <p className="text-[14px] leading-6 text-soft">
            Your plan for <span className="text-ink">{sub.company}</span>:{" "}
            {sub.sentSteps === 0 ? `it starts ${sub.nextOn ? `on ${longDate(sub.nextOn)}` : "soon"}.` : `day ${sub.sentSteps} of ${sub.totalSteps} sent.`} Day{" "}
            {sub.sentSteps + 1} goes to <span className="text-ink break-all">{accountEmail}</span>.
          </p>
          <div className="mt-4 max-w-[240px]">
            <label htmlFor="plan-hour" className={LABEL}>
              Send it at
            </label>
            <div className="relative">
              <select id="plan-hour" value={sendHour} onChange={(e) => setSendHour(Number(e.target.value))} className={`${FIELD} pr-10 appearance-none cursor-pointer`}>
                {hours.map((h) => (
                  <option key={h} value={h}>
                    {hourLabel(h)}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" aria-hidden="true" />
            </div>
            <p className="mt-2 text-[13px] text-muted">In your time zone ({sub.timeZone.replace(/_/g, " ")}).</p>
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <button type="submit" disabled={busy || sendHour === sub.sendHour} className={PRIMARY_INLINE}>
              Save
            </button>
            <Link href={planLink} className={SECONDARY_INLINE}>
              Open the plan
            </Link>
            <button type="button" onClick={stop} disabled={busy} className={SECONDARY_INLINE}>
              Stop daily emails
            </button>
          </div>
          {error && <p role="alert" className="ll-swap mt-4 text-[13px] text-danger">{error}</p>}
        </form>
      )}
    </SettingsSection>
  );
}
