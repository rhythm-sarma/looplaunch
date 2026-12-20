"use client";

import { useState } from "react";
import { Building2, Globe, LayoutList, Lightbulb, PenLine, Search } from "lucide-react";
import CallChip, { type CallChipStatus } from "@/components/reactbits/CallChip";
import { stagesDone } from "@/lib/intelligence/summary";
import type { PipelineStatus } from "@/lib/intelligence/types";

interface ResearchProgressProps {
  /** The pipeline's status; undefined before the first poll answers */
  status?: PipelineStatus;
  /** The research is done and Loopy is writing the strategy */
  writing: boolean;
  /** The strategy is written and Loopy is laying it out for the tabs */
  layingOut?: boolean;
  companyName: string;
}

/**
 * The research as a column of tool chips (React Bits CallChip). The running one fills and keeps its
 * own clock; finished ones wash purple and take a tick; a failed stage shakes red.
 */
export function ResearchProgress({ status, writing, layingOut = false, companyName }: ResearchProgressProps) {
  const done = status ? stagesDone(status) : 0;
  const failed = status === "error";

  const stages = [
    { icon: <Globe size={15} strokeWidth={1.8} />, name: "Read", argument: "the website", expectedMs: 25_000 },
    { icon: <Building2 size={15} strokeWidth={1.8} />, name: "Profile", argument: companyName, expectedMs: 20_000 },
    { icon: <Search size={15} strokeWidth={1.8} />, name: "Search Google", argument: "competitors · ads · questions", expectedMs: 70_000 },
    { icon: <Lightbulb size={15} strokeWidth={1.8} />, name: "Diagnose", argument: "where you can win", expectedMs: 30_000 },
  ];

  const stateOf = (i: number): CallChipStatus => {
    if (i < done) return "done";
    if (i === done) return failed ? "error" : status === "ready" ? "done" : "running";
    return "idle";
  };

  // A chip keeps a clock only once it has run while this page was open; stages finished before
  // the visit have no honest duration to show.
  const [watched, setWatched] = useState<number[]>([]);
  const runningNow = status ? [0, 1, 2, 3, 4, 5].filter((i) => (i < 4 ? stateOf(i) === "running" : i === 4 ? writing : layingOut)) : [];
  const newlyRunning = runningNow.filter((i) => !watched.includes(i));
  if (newlyRunning.length) setWatched([...watched, ...newlyRunning]);

  return (
    <ol className="flex flex-col items-start gap-2 min-w-0" aria-label="Research progress">
      {stages.map((stage, i) => (
        <li key={stage.name} className="max-w-full">
          <CallChip
            icon={stage.icon}
            name={stage.name}
            argument={stage.argument}
            status={stateOf(i)}
            expectedMs={stage.expectedMs}
            showTimer={watched.includes(i)}
            size={36}
            radius={12}
            color="var(--c-ink)"
            surfaceColor="var(--c-field)"
            progressColor="var(--c-violet)"
            progressOpacity={0.22}
            doneColor="var(--c-violet-mid)"
            errorColor="var(--c-danger)"
            className="max-w-full"
          />
        </li>
      ))}
      <li className="max-w-full">
        <CallChip
          icon={<PenLine size={15} strokeWidth={1.8} />}
          name="Write"
          argument="your 7-day strategy"
          status={writing ? "running" : layingOut ? "done" : "idle"}
          expectedMs={45_000}
          showTimer={watched.includes(4)}
          size={36}
          radius={12}
          color="var(--c-ink)"
          surfaceColor="var(--c-field)"
          progressColor="var(--c-violet)"
          progressOpacity={0.22}
          doneColor="var(--c-violet-mid)"
          errorColor="var(--c-danger)"
          className="max-w-full"
        />
      </li>
      <li className="max-w-full">
        <CallChip
          icon={<LayoutList size={15} strokeWidth={1.8} />}
          name="Lay out"
          argument="your plan, day by day"
          status={layingOut ? "running" : "idle"}
          expectedMs={20_000}
          showTimer={watched.includes(5)}
          size={36}
          radius={12}
          color="var(--c-ink)"
          surfaceColor="var(--c-field)"
          progressColor="var(--c-violet)"
          progressOpacity={0.22}
          doneColor="var(--c-violet-mid)"
          errorColor="var(--c-danger)"
          className="max-w-full"
        />
      </li>
    </ol>
  );
}
