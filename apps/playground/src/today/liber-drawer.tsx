import { Composer, Drawer, IconButton, Kbd, Presence } from "@liberty/ds";
import { SidebarSimpleIcon } from "@phosphor-icons/react";
import { useEffect, useRef } from "react";
import { ROOMS, streamFor } from "./data";
import { MessageView } from "./message-view";
import { WeekCard } from "./week-card";
import { useDrawer, useToday } from "./today-context";
import type { StreamId } from "./types";

/** The time stamp at the top of each conversation. */
const STAMP: Readonly<Record<StreamId, string>> = {
  today: "Today, 07:52",
  zitemaker: "Today, 08:10",
  minecraft: "Today, 08:20",
  startup: "Yesterday, 18:40",
  life: "Today, 07:30",
  lockdown: "09:41",
};

/** Liber: a panel on the edge of the frame, or a sheet you drag away on a phone. */
export function LiberDrawer() {
  const { state, api } = useToday();
  const open = useDrawer();
  const stream = streamFor(state.room);
  const lines = state.chats[stream];
  const thinking = state.thinking?.id === stream;
  const locked = state.room === "lockdown";
  const body = useRef<HTMLDivElement>(null);
  const seen = useRef({ stream, count: 0, shown: false });

  // The newest line stays in view: the first time at once, after that with a short scroll.
  const count = lines.length;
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
      open={open}
      onOpenChange={(open) => {
        if (!open) api.closeDrawer();
      }}
      flush
      glass={locked}
      className="h-full w-(--container-drawer) max-sheet:w-auto"
      header={
        <>
        <div className="flex h-16 items-center gap-2.5 ps-4.5 pe-3.5">
          <Presence state={thinking ? "thinking" : "watching"} size="md" />
          <div className="min-w-0 flex-1">
            <p className="text-body-sm leading-tight font-medium">Liber</p>
            <p className="text-caption text-ink-2">{locked ? "Holding the line with you" : `Looking at ${ROOMS[state.room].name} with you`}</p>
          </div>
          <IconButton label="Hide Liber" icon={<SidebarSimpleIcon />} onClick={api.closeDrawer} className="max-sheet:hidden" />
        </div>
        {locked && state.lock ? <WeekCard /> : null}
        </>
      }
      footer={
        <div className="px-2.5 pt-1 max-sheet:pb-3">
          <Composer
            label="Message Liber"
            placeholder={locked ? "Tell Liber what’s pulling you" : "Ramble to Liber"}
            listening={state.listening}
            onListeningChange={(on) => {
              api.setListening(on, stream);
            }}
            onSend={(text) => {
              api.send(text, stream);
            }}
          />
          <p className="flex items-center justify-center gap-1.5 py-2.5 text-micro text-ink-3 max-sheet:hidden">
            <Kbd>Alt Space</Kbd>
            from anywhere
          </p>
        </div>
      }
    >
      <div ref={body} className="flex min-h-full flex-col justify-end gap-3 px-4.5 pt-4 pb-3">
        <p className="mb-0.5 self-center text-micro text-ink-3 tabular-nums">{STAMP[stream]}</p>
        {lines.map((line) => (
          <MessageView key={line.id} line={line} />
        ))}
      </div>
    </Drawer>
  );
}
