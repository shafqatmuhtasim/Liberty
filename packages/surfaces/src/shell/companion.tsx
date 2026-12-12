import { useItem, useLockdownStatus } from "@liberty/client";
import { Drawer, IconButton, Segmented, SidebarIcon, SlidersIcon, SpacesIcon, Tooltip, cn, trackPointer, useSheet } from "@liberty/ds";
import type { SpaceId } from "@liberty/domain";
import { useState } from "react";
import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { COMPANION_STREAM, DEFAULT_DRAWER_WIDTH, MAX_DRAWER_WIDTH, MIN_DRAWER_WIDTH, useShell } from "./context";
import { ConversationBody, ConversationFooter, ConversationTools, useConversation } from "./conversation";
import { LiberAvatar, PRESENCE_LOOK, useLiberPresence } from "./presence";

function StreamSwitch() {
  const { stream, spaceId, talkIn } = useShell();
  const streamSpace = stream.stream === "space" ? stream.spaceId : null;
  const shown = streamSpace ?? spaceId;
  const space = useItem(shown ?? ("" as SpaceId));
  if (!shown || !space || space.kind !== "space") return null;
  return (
    <Segmented
      label="Where Liber talks"
      value={stream.stream === "space" ? "space" : "companion"}
      options={[
        { value: "companion", label: "Companion" },
        { value: "space", label: space.fields.name },
      ]}
      onValueChange={(value) => {
        talkIn(value === "space" ? { stream: "space", spaceId: shown } : COMPANION_STREAM);
      }}
      className="mx-4.5 mb-2"
    />
  );
}

const KEY_STEP = 24;

/** The widest Liber may be in this window, so the room beside it always keeps a usable column. */
const widest = () => Math.max(MIN_DRAWER_WIDTH, Math.min(MAX_DRAWER_WIDTH, window.innerWidth - 640));

/**
 * The seam on Liber's start edge. Drag it to set the panel's width (it follows the hand exactly: the frame's glide
 * is off while you hold it), double-click it to go back to 420px, or focus it and use the arrow keys. A hairline
 * firms up along the edge and a grip appears under the pointer; at rest it is invisible.
 */
function ResizeHandle({ onResizingChange }: { onResizingChange?: ((resizing: boolean) => void) | undefined }) {
  const { drawerWidth, setDrawerWidth } = useShell();
  const [resizing, setResizing] = useState(false);

  const begin = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const start = drawerWidth;
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const body = document.body.style;
    const before = { cursor: body.cursor, userSelect: body.userSelect };
    let last = start;
    trackPointer(event, {
      threshold: 1,
      onStart: () => {
        setResizing(true);
        onResizingChange?.(true);
        body.cursor = "col-resize";
        body.userSelect = "none";
      },
      onMove: (dx) => {
        last = Math.min(widest(), start + (rtl ? dx : -dx));
        setDrawerWidth(last, false);
      },
      onEnd: ({ moved }) => {
        body.cursor = before.cursor;
        body.userSelect = before.userSelect;
        if (!moved) return;
        setDrawerWidth(last);
        setResizing(false);
        onResizingChange?.(false);
      },
    });
  };

  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const wider = rtl ? "ArrowRight" : "ArrowLeft";
    const narrower = rtl ? "ArrowLeft" : "ArrowRight";
    const next =
      event.key === wider
        ? drawerWidth + KEY_STEP
        : event.key === narrower
          ? drawerWidth - KEY_STEP
          : event.key === "Home"
            ? MIN_DRAWER_WIDTH
            : event.key === "End"
              ? widest()
              : event.key === "Enter"
                ? DEFAULT_DRAWER_WIDTH
                : null;
    if (next === null) return;
    event.preventDefault();
    setDrawerWidth(Math.min(widest(), next));
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize Liber"
      aria-valuemin={MIN_DRAWER_WIDTH}
      aria-valuemax={MAX_DRAWER_WIDTH}
      aria-valuenow={drawerWidth}
      aria-valuetext={`${String(drawerWidth)} pixels wide`}
      tabIndex={0}
      data-resizing={resizing ? "" : undefined}
      onPointerDown={begin}
      onDoubleClick={() => {
        setDrawerWidth(DEFAULT_DRAWER_WIDTH);
      }}
      onKeyDown={keys}
      className="group/seam absolute inset-y-0 start-0 z-10 w-2.5 cursor-col-resize touch-none focus-visible:-outline-offset-2 max-sheet:hidden"
    >
      <span
        aria-hidden="true"
        className="absolute inset-y-0 start-0 w-px bg-line-2 opacity-0 transition-opacity duration-hover ease-out group-hover/seam:opacity-100 group-data-resizing/seam:opacity-100"
      />
      <span
        aria-hidden="true"
        className={cn(
          "absolute start-1 top-1/2 h-9 w-1 -translate-y-1/2 rounded-full bg-ink-4 opacity-0",
          "transition-[opacity,scale] duration-hover ease-out group-hover/seam:opacity-100 group-focus-visible/seam:opacity-100",
          "group-data-resizing/seam:scale-y-110 group-data-resizing/seam:bg-ink-3 group-data-resizing/seam:opacity-100",
        )}
      />
    </div>
  );
}

export interface LiberCompanionProps {
  /** Told when a drag on the resize seam starts and ends, so the frame can stop gliding and follow the hand. */
  onResizingChange?: (resizing: boolean) => void;
}

/** Liber: docked at the edge of the frame on a desktop, resizable from its start edge; a sheet you drag away on a phone. */
export function LiberCompanion({ onResizingChange }: LiberCompanionProps = {}) {
  const shell = useShell();
  const { stream, drawer, setDrawer, openSettings: showSettings, expandLiber } = shell;
  const phone = useSheet();
  const convo = useConversation(stream, drawer);
  const presence = useLiberPresence(stream, false);
  const lockdown = useLockdownStatus();
  const locked = lockdown !== "pc_offline" && lockdown.lock.state === "locked";

  const openSettings = (tab?: "brain") => {
    showSettings(tab);
    if (phone) setDrawer(false);
  };

  return (
    <div className="relative flex h-full max-sheet:contents">
      {drawer ? <ResizeHandle onResizingChange={onResizingChange} /> : null}
      <Drawer
        label="Liber"
        open={drawer}
        onOpenChange={setDrawer}
        flush
        glass={locked}
        className="h-full w-[var(--drawer-width)] max-sheet:w-auto"
        header={
          <>
            <div className="flex h-14 items-center gap-2.5 ps-4.5 pe-2.5">
              <LiberAvatar presence={presence} size="md" />
              <div className="min-w-0 flex-1">
                <p className="text-section">Liber</p>
                <p className="truncate text-caption text-ink-2">{PRESENCE_LOOK[presence].line}</p>
              </div>
              <ConversationTools convo={convo} />
              <Tooltip label="Open Liber full screen">
                <IconButton
                  label="Open Liber full screen"
                  icon={<SpacesIcon />}
                  onClick={() => {
                    expandLiber();
                    if (phone) setDrawer(false);
                  }}
                />
              </Tooltip>
              <Tooltip label="Liber settings" shortcut="Ctrl ,">
                <IconButton
                  label="Liber settings"
                  icon={<SlidersIcon />}
                  onClick={() => {
                    openSettings();
                  }}
                />
              </Tooltip>
              <Tooltip label="Hide Liber" shortcut="Ctrl L">
                <IconButton
                  label="Hide Liber"
                  icon={
                    <span className="inline-grid -scale-x-100">
                      <SidebarIcon />
                    </span>
                  }
                  aria-keyshortcuts="Control+L"
                  onClick={() => {
                    setDrawer(false);
                  }}
                  className="max-sheet:hidden"
                />
              </Tooltip>
            </div>
            <StreamSwitch />
          </>
        }
        footer={<ConversationFooter convo={convo} locked={locked} />}
      >
        <ConversationBody convo={convo} openSettings={openSettings} />
      </Drawer>
    </div>
  );
}
