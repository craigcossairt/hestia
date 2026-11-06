"use client";

import { cn } from "@/lib/utils";
import { ModalFrame } from "./modal-frame";

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  className?: string;
  title?: string;
  side?: "right" | "bottom";
}

export function Drawer({ open, onClose, children, className, title, side = "right" }: DrawerProps) {
  return (
    <ModalFrame open={open} onClose={onClose} title={title} className={cn(
      "fixed bg-card text-ink border-ink-l shadow-[var(--shadow-2)] overflow-auto p-0 backdrop:bg-ink/40",
      side === "right"
        ? "inset-y-0 left-auto right-0 m-0 w-full max-w-md h-dvh max-h-dvh border-l rounded-l-card"
        : "top-auto inset-x-0 bottom-0 m-0 w-full max-w-none max-h-[80dvh] border-t rounded-t-card pb-[env(safe-area-inset-bottom)]",
      className,
    )}>
      <div className="flex flex-col">{children}</div>
    </ModalFrame>
  );
}
