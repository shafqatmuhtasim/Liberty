import { Composer, Drawer, IconButton, Presence } from "@liberty/ds";
import { XIcon } from "@phosphor-icons/react";
import { useEffect, useRef } from "react";
import { ROOMS, streamFor } from "./data";
import { MessageView } from "./message-view";
import { useToday } from "./today-context";

/** Liber: a card beside the page, or a sheet you drag away on a phone. */
export function LiberDrawer() {
  const { state, api } = useToday();
  const stream = streamFor(state.room);
  const lines = state.chats[stream];
  const thinking = state.thinking?.id === stream;
  const body = useRef<HTMLDivElement>(null);
  const seen = useRef({ stream, count: 0, shown: false });

  // The newest line stays in view: the first time at once, after that with a short scroll.
  const count = lines.length + (thinking ? 1 : 0);
  useEffect(() => {
    const scroller = body.current?.parentElement;
    if (!scroller) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const grew = seen.current.shown && seen.current.stream === stream && count > seen.current.count;
    scroller.scrollTo({ top: scroller.scrollHeight, behavior: grew && !reduced ? "smooth" : "auto" });
    seen.current = { stream, count, shown: true };
  }, [count, stream]);

  // Asked to start talking: the field takes focus once the drawer is open.
  const asked = state.composerFocus;
  useEffect(() => {
    if (asked === 0) return;
    body.current?.closest("aside")?.querySelector("input")?.focus({ preventScroll: true });
  }, [asked]);

  return (
    <Drawer
      label="Liber"
      open={state.drawer}
      onOpenChange={(open) => {
        if (!open) api.closeDrawer();
      }}
      header={
        <div className="flex items-center gap-2.75 py-3 ps-4 pe-3">
          <Presence state={thinking ? "thinking" : "idle"} size="md" />
          <div className="min-w-0 flex-1">
            <p className="text-body leading-tight font-bold">Liber</p>
            <p className="text-label text-ink-3">Looking at {ROOMS[state.room].name} with you</p>
          </div>
          <IconButton label="Hide Liber" icon={<XIcon />} onClick={api.closeDrawer} />
        </div>
      }
      footer={
        <div className="px-2.5 pt-1 pb-2.5">
          <Composer
            label="Message Liber"
            listening={state.listening}
            onListeningChange={(on) => {
              api.setListening(on, stream);
            }}
            onSend={(text) => {
              api.send(text, stream);
            }}
          />
        </div>
      }
    >
      <div ref={body} className="flex min-h-full flex-col justify-end gap-3.5 px-4 pt-5.5 pb-3">
        {lines.map((line) => (
          <MessageView key={line.id} line={line} />
        ))}
        {thinking ? (
          <div className="arrive flex items-center gap-2.5 text-label text-ink-3">
            <Presence state="thinking" size="sm" />
            <span>Thinking</span>
          </div>
        ) : null}
      </div>
    </Drawer>
  );
}
