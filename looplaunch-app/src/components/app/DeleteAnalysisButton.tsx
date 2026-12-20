"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Tip } from "@/components/ui/Tip";
import { toast } from "@/lib/toast";
import { useHistoryRemoval } from "./HistoryList";

interface DeleteAnalysisButtonProps {
  sessionId: string;
  companyName: string;
  className?: string;
}

/**
 * Trash button on a History card: asks first, then the row goes at once while the analysis and
 * its chat are deleted. If that fails, the row comes back.
 */
export function DeleteAnalysisButton({ sessionId, companyName, className = "" }: DeleteAnalysisButtonProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { hide, restore } = useHistoryRemoval();

  const remove = async () => {
    setOpen(false);
    hide(sessionId);
    const res = await fetch("/api/intelligence/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
    if (!res?.ok) {
      restore(sessionId);
      toast(`Couldn't delete ${companyName}`, { description: data?.error || "It's back in your History. Please try again.", tone: "error" });
      return;
    }
    toast(`${companyName} deleted`, { description: "The analysis and its chat are gone from your History." });
    router.refresh();
  };

  return (
    <>
      <span className={className}>
        <Tip label="Delete analysis">
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label={`Delete the analysis of ${companyName}`}
            className="w-8 h-8 pointer-coarse:w-10 pointer-coarse:h-10 rounded-full flex items-center justify-center text-muted hover:text-danger hover:bg-danger-line/25 active:scale-90 transition cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </Tip>
      </span>
      <ConfirmDialog
        open={open}
        title={`Delete ${companyName}?`}
        description="This removes the analysis and its chat from your History for good."
        confirmLabel="Delete"
        onConfirm={remove}
        onClose={() => setOpen(false)}
      />
    </>
  );
}
