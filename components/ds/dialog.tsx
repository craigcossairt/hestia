"use client";

import { cn } from "@/lib/utils";
import { ModalFrame } from "./modal-frame";

interface DialogProps {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  className?: string;
  title?: string;
  size?: "sm" | "md" | "lg";
}

const sizeClass = { sm: "max-w-sm", md: "max-w-md", lg: "max-w-2xl" };

export function Dialog({ open, onClose, children, className, title, size = "md" }: DialogProps) {
  return (
    <ModalFrame open={open} onClose={onClose} title={title} className={cn(
      "m-auto w-[calc(100%_-_2rem)] bg-card text-ink border border-ink-l rounded-card shadow-[var(--shadow-2)] max-h-[90dvh] overflow-auto p-0 backdrop:bg-ink/40",
      sizeClass[size], className,
    )}>
      <div className="flex flex-col">{children}</div>
    </ModalFrame>
  );
}
