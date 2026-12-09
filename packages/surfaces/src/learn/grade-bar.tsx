import { Button, Kbd } from "@liberty/ds";
import { useEffect, useRef } from "react";
import type { Grade } from "./model";
import { GRADES } from "./model";

/**
 * Grades by the number keys, 1 to 4, while the keyboard isn't in a field: typing an attempt never grades it. The
 * latest handler is always the one called, so the keys follow the subskill and the drill on screen.
 */
export function useGradeKeys(onGrade: (grade: Grade) => void, enabled = true) {
  const latest = useRef(onGrade);
  latest.current = onGrade;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true'], [role='dialog']")) return;
      const found = GRADES.find((g) => g.key === event.key);
      if (!found) return;
      event.preventDefault();
      latest.current(found.value);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [enabled]);
}

export interface GradeBarProps {
  onGrade(grade: Grade): void;
  readonly disabled?: boolean;
  /** Listen for 1 to 4 on the keyboard. One bar on screen at a time should. */
  readonly keys?: boolean;
}

/** Four tactile grades, Again to Easy, each with its key. Good is the charcoal one: it is the honest default. */
export function GradeBar({ onGrade, disabled = false, keys = true }: GradeBarProps) {
  useGradeKeys(onGrade, keys && !disabled);
  return (
    <div role="group" aria-label="Grade your recall" className="grid grid-cols-4 gap-2 @max-room-narrow/horizon:grid-cols-2">
      {GRADES.map((g) => (
        <Button
          key={g.value}
          variant={g.value === "good" ? "primary" : "secondary"}
          size="lg"
          disabled={disabled}
          aria-keyshortcuts={g.key}
          title={g.line}
          onClick={() => {
            onGrade(g.value);
          }}
        >
          <Kbd variant={g.value === "good" ? "inverse" : "default"}>{g.key}</Kbd>
          {g.label}
        </Button>
      ))}
    </div>
  );
}
