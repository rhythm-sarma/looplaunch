"use client";

import { Check } from "lucide-react";
import { PipelineStrip } from "@/components/dashboard/PipelineStrip";
import { LoopyMascot } from "@/components/loopy/LoopyMascot";
import { displayDomain } from "@/lib/intelligence/summary";
import { localYmd, startAnswerText } from "@/lib/intelligence/start-date";
import { STEPS, answerText, type OnboardingData, type StepKey } from "@/lib/onboarding/types";

/** Short names for the brief, in question order. */
const BRIEF_LABELS: Partial<Record<StepKey, string>> = {
  website: "Website",
  role: "Your role",
  industry: "Industry",
  stage: "Stage",
  coreOffer: "What you sell",
  audience: "Who buys",
  salesChannels: "Where you sell",
  biggestHeadache: "Biggest headache",
  thirtyDayGoal: "30-day goal",
  pitchDeck: "Pitch deck",
};

/**
 * The visitor's own answers, filling in as they go: what the research will be built from. The last
 * row is "When do you want to start?", which the New analysis page asks after the deck.
 */
export function BriefPanel({ data, currentKey, askingStart = false }: { data: OnboardingData; currentKey: StepKey; askingStart?: boolean }) {
  const steps = STEPS.filter((s) => s.field);
  // The count is of the ten questions; the optional deck doesn't hold it back.
  const required = steps.filter((s) => !s.optional);
  const start = startAnswerText(data.startDate, localYmd());
  const answered = required.filter((s) => answerText(data, s.field!)).length + (start ? 1 : 0);

  return (
    <div data-ui className="rounded-2xl bg-surface border border-line p-5 max-w-[560px] lg:ml-auto">
      <div className="flex items-center gap-3">
        <LoopyMascot size={40} />
        <div className="min-w-0">
          <p className="text-[15px] font-semibold text-ink">Your brief</p>
          <p className="text-[13px] text-soft truncate">
            {data.website ? `For ${displayDomain(data.website)}` : "The research is built from these answers"}
          </p>
        </div>
        <span className="ml-auto text-[13px] text-soft tabular-nums shrink-0">
          {answered} of {required.length + 1}
        </span>
      </div>

      <ol className="mt-4 divide-y divide-hair">
        {steps.map((s) => {
          const value = answerText(data, s.field!);
          const current = s.key === currentKey;
          // A list of picks (who buys, where you sell) can be long: it wraps under itself instead of being cut off
          const list = s.inputType === "multiselect";
          return (
            <li key={s.key} className={`flex ${list ? "items-start" : "items-center"} gap-3 py-2.5 min-h-[44px]`}>
              <span
                className={`flex items-center justify-center w-5 h-5 rounded-full shrink-0 ${
                  value ? "bg-violet text-white" : current ? "border-2 border-violet" : "border border-line-hover"
                }`}
                aria-hidden="true"
              >
                {value && <Check className="w-3 h-3" strokeWidth={3} />}
              </span>
              <span className={`text-[14px] w-[132px] shrink-0 ${current ? "text-ink font-medium" : "text-soft"}`}>
                {BRIEF_LABELS[s.key]}
              </span>
              <span className={`text-[14px] min-w-0 ${list ? "text-pretty" : "truncate"} ${value ? "text-ink" : "text-muted"}`}>
                {value
                  ? s.key === "website"
                    ? displayDomain(value)
                    : value
                  : current
                    ? s.optional
                      ? "Adding now (optional)"
                      : "Answering now"
                    : s.optional
                      ? "Optional"
                      : "Not yet"}
              </span>
            </li>
          );
        })}
        <li className="flex items-center gap-3 py-2.5 min-h-[44px]">
          <span
            className={`flex items-center justify-center w-5 h-5 rounded-full shrink-0 ${
              start ? "bg-violet text-white" : askingStart ? "border-2 border-violet" : "border border-line-hover"
            }`}
            aria-hidden="true"
          >
            {start && <Check className="w-3 h-3" strokeWidth={3} />}
          </span>
          <span className={`text-[14px] w-[132px] shrink-0 ${askingStart ? "text-ink font-medium" : "text-soft"}`}>Start</span>
          <span className={`text-[14px] min-w-0 truncate ${start ? "text-ink" : "text-muted"}`}>{start || (askingStart ? "Answering now" : "Not yet")}</span>
        </li>
      </ol>

      <div className="mt-5 pt-4 border-t border-hair">
        <p className="text-[13px] text-soft mb-3">Then the research runs, in four stages</p>
        <PipelineStrip labelled />
      </div>
    </div>
  );
}
