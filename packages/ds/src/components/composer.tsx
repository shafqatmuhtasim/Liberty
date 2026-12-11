import { MicIcon, SendIcon, StopIcon } from "../icons/glyphs";
import { useState } from "react";
import type { ComponentProps, CSSProperties, ReactNode } from "react";
import { cn } from "../lib/cn";
import { IconScale } from "../icons/glyph";

const BARS = Array.from({ length: 22 }, (_, k) => k);

/**
 * The microphone and the stop square share one place. The one that leaves shrinks to a quarter
 * of its size and out of focus while the other arrives from there, on one ease with no bounce.
 */
function VoiceIcon({ listening }: { listening: boolean }) {
  const base = "col-start-1 row-start-1 transition-[scale,opacity,filter] duration-copy ease-out";
  const hidden = "scale-25 opacity-0 blur-tick";
  return (
    <span aria-hidden="true" className="grid place-items-center">
      <MicIcon className={cn(base, listening && hidden)} />
      <StopIcon filled className={cn(base, !listening && hidden)} />
    </span>
  );
}

export interface ComposerProps extends Omit<ComponentProps<"form">, "onSubmit" | "children" | "aria-label"> {
  /** Names the text field for screen readers, for example "Message Liber". */
  label: string;
  placeholder?: string;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /** Called with the text when Enter or the send button is pressed. The field clears after it. */
  onSend: (text: string) => void;
  /** Voice is on: the field is replaced by a live waveform. */
  listening?: boolean;
  defaultListening?: boolean;
  /** Called when the microphone is turned on or off, or send is pressed while listening (false). */
  onListeningChange?: (listening: boolean) => void;
  disabled?: boolean;
  /** The name of the voice button. It stays the same while listening: its pressed state says it is on. */
  voiceLabel?: string;
  /** The words beside the waveform. */
  listeningText?: string;
  sendLabel?: string;
  /** Quiet controls in the bottom bar, beside the voice key: a model picker, say. Leave it out and the bar is just voice and send. */
  controls?: ReactNode;
}

/**
 * A text field over a quiet toolbar, in one floating white card. The field gets the whole top row, with nothing crowding
 * it; the bottom bar holds a hairline voice key and any `controls` on the start side and a round charcoal send key on
 * the end. Enter sends and clears. With voice on, the field gives way to a 22-bar waveform that only scales, so it never
 * touches layout. The card is the one thing with a large, very soft ambient shadow after its hairline ring; while its
 * field has focus the ring firms up and the shadow deepens a little. The waveform is the one place terracotta moves.
 */
export function Composer({
  label,
  placeholder = "Ramble to Liber",
  value,
  defaultValue = "",
  onValueChange,
  onSend,
  listening,
  defaultListening = false,
  onListeningChange,
  disabled = false,
  voiceLabel = "Talk instead",
  listeningText = "Listening",
  sendLabel = "Send",
  controls,
  className,
  ...props
}: ComposerProps) {
  const [text, setText] = useState(defaultValue);
  const [voice, setVoice] = useState(defaultListening);
  const draft = value ?? text;
  const isListening = listening ?? voice;
  const canSend = isListening || draft.trim().length > 0;

  const changeText = (next: string) => {
    setText(next);
    onValueChange?.(next);
  };
  const changeListening = (next: boolean) => {
    setVoice(next);
    onListeningChange?.(next);
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (disabled) return;
        if (isListening) {
          changeListening(false);
          return;
        }
        const sent = draft.trim();
        if (!sent) return;
        onSend(sent);
        changeText("");
      }}
      className={cn(
        "flex flex-col rounded-xl bg-raised shadow-floating",
        "transition-[box-shadow] duration-hover ease-out",
        "has-[input:focus]:shadow-composer-focus data-[force=focus]:shadow-composer-focus data-[force=focus]:outline-none",
        className,
      )}
      {...props}
    >
      <div className="px-4 pt-3.5 pb-2">
        {isListening ? (
          <div className="flex h-7 min-w-0 items-center gap-2.5 text-label text-ink-3">
            <span aria-hidden="true" className="flex h-6 min-w-30 flex-1 items-center gap-0.625 overflow-hidden">
              {BARS.map((k) => (
                <i key={k} style={{ "--k": k } as CSSProperties} className="wave-bar h-full w-0.75 shrink-0 rounded-full bg-accent-bright" />
              ))}
            </span>
            <span>{listeningText}</span>
          </div>
        ) : (
          <input
            type="text"
            aria-label={label}
            autoComplete="off"
            placeholder={placeholder}
            value={draft}
            disabled={disabled}
            onChange={(event) => {
              changeText(event.target.value);
            }}
            className="h-7 w-full min-w-0 bg-transparent text-body text-ink caret-accent outline-none focus-visible:outline-none disabled:opacity-50"
          />
        )}
      </div>
      <div className="flex items-center justify-between gap-2 px-2.5 pt-1 pb-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            aria-label={voiceLabel}
            aria-pressed={isListening}
            disabled={disabled}
            onClick={() => {
              changeListening(!isListening);
            }}
            className={cn(
              "relative inline-grid size-8.5 shrink-0 place-items-center rounded-full border border-line text-ink-3 detent-small",
              "after:absolute after:-inset-0.75 after:content-['']",
              "hover-fine:bg-wash hover-fine:text-ink aria-pressed:bg-wash-2 aria-pressed:text-ink disabled:opacity-50",
            )}
          >
            <IconScale size={18}>
              <VoiceIcon listening={isListening} />
            </IconScale>
          </button>
          {controls}
        </div>
        <button
          type="submit"
          aria-label={sendLabel}
          disabled={disabled || !canSend}
          className="grid size-8.5 shrink-0 place-items-center rounded-full material-charcoal veil detent disabled:opacity-40"
        >
          <SendIcon size={17} className="relative" />
        </button>
      </div>
    </form>
  );
}
