import { useImperativeHandle, useRef, useState } from "react";
import type { ComponentProps, DragEvent, ReactNode, Ref } from "react";
import { cn } from "../lib/cn";

export interface FileDropHandle {
  open: () => void;
}

export interface FileDropProps extends Omit<ComponentProps<"button">, "children" | "aria-label" | "type"> {
  /** Accepted file extensions or MIME types passed to the underlying file picker. */
  accept?: string;
  disabled?: boolean;
  /** Accessible button label. */
  label: string;
  /** Centered instructional content inside the dashed target. */
  hint: ReactNode;
  onFile: (file: File) => void;
  /** Imperative ref exposing `.open()` so external toolbar buttons can share the picker input. */
  pickerRef?: Ref<FileDropHandle>;
}

/**
 * Accessible drag-and-drop and click-to-pick file dropzone with flicker-free drag depth tracking.
 */
export function FileDrop({
  accept,
  disabled = false,
  label,
  hint,
  onFile,
  pickerRef,
  className,
  onClick,
  ...props
}: FileDropProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const depthRef = useRef(0);
  const [dragging, setDragging] = useState(false);

  const openPicker = () => {
    if (!disabled) inputRef.current?.click();
  };

  useImperativeHandle(pickerRef, () => ({ open: openPicker }), [disabled]);

  const handleDragEnter = (event: DragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    depthRef.current += 1;
    if (!disabled) setDragging(true);
  };

  const handleDragOver = (event: DragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    if (!disabled && event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  };

  const handleDragLeave = (event: DragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    depthRef.current = Math.max(0, depthRef.current - 1);
    if (depthRef.current === 0) setDragging(false);
  };

  const handleDrop = (event: DragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    depthRef.current = 0;
    setDragging(false);
    if (disabled) return;
    const file = event.dataTransfer?.files?.[0];
    if (file) onFile(file);
  };

  return (
    <>
      <button
        type="button"
        aria-label={label}
        disabled={disabled}
        data-over={dragging ? "true" : undefined}
        onClick={(event) => {
          onClick?.(event);
          if (!event.defaultPrevented) openPicker();
        }}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          "grid min-h-37.5 w-full place-items-center rounded-card p-4 text-center text-body-sm text-ink-3 file-drop-surface",
          "transition-[background-color,border-color,color] duration-hover ease-out detent-card",
          "hover-fine:bg-sunken hover-fine:text-ink-2 disabled:opacity-50",
          className,
        )}
        {...props}
      >
        <span className="pointer-events-none">{hint}</span>
      </button>
      <input
        ref={inputRef}
        type="file"
        hidden
        accept={accept}
        disabled={disabled}
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onFile(file);
          event.target.value = "";
        }}
      />
    </>
  );
}
