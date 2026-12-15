"use client";

import {openingDialog} from "@/lib/diagnostics";
import { useEffect, useId, useRef } from "react";

let modalCount = 0;
let previousOverflow = "";

/** Native modal dialogs contain focus and make the rest of the page inert. */
export function ModalFrame({ open, onClose, children, className, title }: {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  className: string;
  title?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const headingId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const labelFromHeading = () => {
      const heading = dialog.querySelector<HTMLElement>("h1,h2,h3");
      if (!title && heading) {
        if (!heading.id) heading.id = headingId;
        dialog.setAttribute("aria-labelledby", heading.id);
      } else dialog.removeAttribute("aria-labelledby");
    };
    labelFromHeading();
    const observer = new MutationObserver(labelFromHeading);
    observer.observe(dialog, { childList: true, subtree: true });
    if (modalCount++ === 0) {
      previousOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    dialog.showModal();
    openingDialog();
    return () => {
      observer.disconnect();
      dialog.close();
      if (--modalCount === 0) document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [open, title, headingId]);

  if (!open) return null;
  return (
    <dialog
      ref={ref}
      aria-label={title ?? "Hestia dialog"}
      aria-modal="true"
      className={className}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
      }}
    >
      {children}
    </dialog>
  );
}
