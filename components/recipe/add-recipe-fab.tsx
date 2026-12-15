"use client";

import { useState } from "react";
import { DialogLoading } from "@/components/ds/dialog-loading";
import type { DraftTitle } from "@/app/(app)/recipes/capture-actions";
import { Plus } from "lucide-react";
import dynamic from "next/dynamic";
const AddRecipeModal = dynamic(() => import("./add-recipe-modal").then((m) => m.AddRecipeModal), {
  loading: DialogLoading,
});

export function AddRecipeFab({ drafts = [] }: { drafts?: DraftTitle[] }) {
  const [open, setOpen] = useState(false);
  const [inbox, setInbox] = useState(false);
  return (
    <div className="flex gap-3 flex-wrap">
      {drafts.length > 0 && (
        <button
          className="min-h-11 text-accent font-medium"
          onClick={() => {
            setInbox(true);
            setOpen(true);
          }}
        >
          Drafts ({drafts.length})
        </button>
      )}
      <button
        onClick={() => {
          setInbox(false);
          setOpen(true);
        }}
        className="min-h-11 flex items-center gap-2 px-5 py-3 rounded-thumb bg-action text-action-ink shadow-[var(--shadow-2)] hover:opacity-90 transition-opacity font-sans text-[14px] font-medium"
        aria-label="Add recipe"
      >
        <Plus size={16} strokeWidth={2} />
        Add recipe
      </button>
      {open && <AddRecipeModal drafts={drafts} inbox={inbox} open={open} onClose={() => setOpen(false)} />}
    </div>
  );
}
