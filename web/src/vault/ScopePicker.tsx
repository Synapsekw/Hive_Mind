"use client";

// The list heading opens the folder and topic picker. Vault closes it on selection.
import { useEffect, useId, useRef, type ReactNode } from "react";
import { useDismiss } from "../map/useDismiss";
import s from "./vault.module.css";

export function ScopePicker({
  title,
  open,
  onOpenChange,
  children,
}: {
  title: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useDismiss({
    open,
    root,
    button,
    onClose: (refocus) => {
      onOpenChange(false);
      if (refocus) button.current?.focus();
    },
  });

  // A choice made inside the popover unmounts the button that held the focus: when the popover
  // closes and the focus has nowhere to be, it goes back to the picker button.
  const was = useRef(open);
  useEffect(() => {
    if (was.current && !open) {
      const at = document.activeElement;
      if (!at || at === document.body) button.current?.focus();
    }
    was.current = open;
  }, [open]);

  return (
    <div ref={root} className={s.scopePicker}>
      <h2 className={s.listTitlePick} aria-label={title}>
        <button
          ref={button}
          type="button"
          className={s.scopeButton}
          aria-label={`Choose folder or topic: ${title}`}
          aria-expanded={open}
          aria-controls={open ? `${id}-pop` : undefined}
          onClick={() => onOpenChange(!open)}
        >
          <svg
            aria-hidden="true"
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round"
          >
            <path d="M1.5 4a1 1 0 0 1 1-1h3.7L8 5h5.5a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1Z" />
          </svg>
          <span className={s.scopeTitle} title={title}>
            {title}
          </span>
          <svg
            aria-hidden="true"
            width="12"
            height="12"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path
              d={open ? "M3.5 10 8 5.5l4.5 4.5" : "M3.5 6l4.5 4.5L12.5 6"}
            />
          </svg>
        </button>
      </h2>
      {open && (
        <div
          id={`${id}-pop`}
          role="group"
          aria-label="Folders and topics"
          className={s.scopePop}
        >
          {children}
        </div>
      )}
    </div>
  );
}
