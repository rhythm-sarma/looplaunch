"use client";

import type { ContentPreview, ContentTool, ProfileScore } from "@/lib/intelligence/types";
import { ProfileScoreCard } from "./InstagramTools";
import { ToolCards, type Origin } from "./ToolCards";

interface PostTabProps {
  /** What the tools found, when they have run: the first look on their cards */
  preview?: ContentPreview;
  onOpenTool: (tool: ContentTool, origin: Origin) => void;
  /** The Instagram score is kept on the strategy, so there is none before a strategy is written */
  profile?: {
    score?: ProfileScore;
    onScore: (text: string, images: Blob[], username?: string) => Promise<unknown>;
  };
}

/**
 * "More for your posts" (the founder's ask, 2026-12-23): the three Google tools first, then the
 * Instagram profile score, in the order the founder listed them. Both used to sit under the scripts on
 * the Content tab. No questions here: people ask Loopy on Strategy and Content.
 */
export function PostTab({ preview, onOpenTool, profile }: PostTabProps) {
  return (
    <div className="@container">
      <ToolCards preview={preview} onOpen={onOpenTool} first />
      {profile ? (
        <ProfileScoreCard score={profile.score} onScore={profile.onScore} />
      ) : (
        <p className="mt-10 @2xl:mt-12 text-[15px] text-soft">Your Instagram score comes once your strategy is written.</p>
      )}
    </div>
  );
}
