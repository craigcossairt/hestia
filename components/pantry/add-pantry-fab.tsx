"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import dynamic from "next/dynamic";
const AddPantryModal = dynamic(() => import("./add-pantry-modal").then((m) => m.AddPantryModal));
import type { PantryLocation } from "@/lib/types/database";

export function AddPantryFab({ defaultLocation }: { defaultLocation: PantryLocation }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="fixed bottom-24 md:bottom-8 right-6 md:right-12 z-30 flex items-center gap-2 px-5 py-3 rounded-full bg-ink text-paper shadow-[var(--shadow-2)] hover:opacity-90 transition-opacity font-sans text-[14px] font-medium"
        aria-label="Add item"
      >
        <Plus size={16} strokeWidth={2} />
        Add item
      </button>
      {open && <AddPantryModal
        open={open}
        onClose={() => setOpen(false)}
        defaultLocation={defaultLocation}
      />}
    </>
  );
}
