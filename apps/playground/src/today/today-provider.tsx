import { toast } from "@liberty/ds";
import { startTransition, useEffect, useReducer, useState } from "react";
import type { ReactNode } from "react";
import { planIds } from "./brain";
import { hhmm } from "./clock";
import { streamFor } from "./data";
import { COLUMNS } from "./room-data";
import { reducer } from "./reducer";
import { initialState } from "./state";
import { TodayContext, useSetDrawer } from "./today-context";
import type { TodayApi } from "./today-context";
import type { SpaceId, StreamId } from "./types";

/** The rooms that wait outside the door while Lockdown is on. */
const HELD_ROOMS: readonly string[] = ["inbox", "zitemaker", "startup", "life"];

/** How long Liber spends on each step before it answers, in milliseconds. */
const STEP_MS = 700;
const FOCUS_MS = 25 * 60 * 1000;
/** What a voice ramble comes out as, since there is no microphone here. */
const RAMBLE = "ugh i am so tired today, make it smaller";

export function TodayProvider({ children }: { children: ReactNode }) {
  // On a phone the drawer is a sheet over the page, so it starts closed there.
  const [state, dispatch] = useReducer(reducer, undefined, () => initialState(Date.now()));
  const setDrawer = useSetDrawer();
  const [sceneryOpen, setSceneryOpen] = useState(false);

  const thinking = state.thinking;
  useEffect(() => {
    if (!thinking) return;
    const timer = window.setTimeout(() => {
      dispatch({ type: "think", now: Date.now() });
    }, STEP_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [thinking]);

  const timerUntil = state.timer?.until;
  useEffect(() => {
    if (timerUntil === undefined) return;
    const timer = window.setTimeout(() => {
      dispatch({ type: "stop-timer" });
      toast("25 minutes done. Stand up.");
    }, Math.max(0, timerUntil - Date.now()));
    return () => {
      window.clearTimeout(timer);
    };
  }, [timerUntil]);

  const lockUntil = state.lock?.until;
  useEffect(() => {
    if (lockUntil === undefined) return;
    const timer = window.setTimeout(() => {
      dispatch({ type: "unlock" });
      toast("Lock finished. You made it.");
    }, Math.max(0, lockUntil - Date.now()));
    return () => {
      window.clearTimeout(timer);
    };
  }, [lockUntil]);

  const cooling = state.lock?.stage === "cooldown" && !state.lock.ready ? state.lock.cooldownUntil : undefined;
  useEffect(() => {
    if (cooling === undefined) return;
    const timer = window.setTimeout(() => {
      dispatch({ type: "lock-ready" });
    }, Math.max(0, cooling - Date.now()));
    return () => {
      window.clearTimeout(timer);
    };
  }, [cooling]);

  // Anything that asks the composer to take focus also needs the drawer open.
  const asked = state.composerFocus;
  useEffect(() => {
    if (asked > 0) startTransition(() => { setDrawer(true); });
  }, [asked]);

  const api: TodayApi = {
    go: (room) => {
      // While you are locked in, what is held does not open: you stay where you are, and are told.
      if (state.lock && HELD_ROOMS.includes(room)) {
        toast(`Held until ${hhmm(state.lock.until)}. Everything else waits.`);
        return;
      }
      dispatch({ type: "go", room });
    },
    toggleDrawer: () => {
      startTransition(() => {
        setDrawer((open) => !open);
      });
    },
    closeDrawer: () => {
      startTransition(() => {
        setDrawer(false);
      });
    },
    openChat: () => {
      startTransition(() => {
        setDrawer(true);
        dispatch({ type: "open-chat" });
      });
    },
    send: (text: string, id: StreamId) => {
      dispatch({ type: "send", id, text, now: Date.now() });
    },
    tell: (text) => {
      startTransition(() => {
        setDrawer(true);
        dispatch({ type: "send", id: streamFor(state.room), text, now: Date.now() });
      });
    },
    setListening: (on, id) => {
      dispatch({ type: "listening", on });
      // Turning the microphone off, or pressing send while it is on, ends the ramble: Liber hears it.
      if (!on && state.listening) dispatch({ type: "send", id, text: RAMBLE, now: Date.now() });
    },
    toggleDone: (id) => {
      const finishing = !state.done.includes(id) && planIds(state.energy).every((each) => each === id || state.done.includes(each));
      dispatch({ type: "done", id });
      if (finishing) toast("That’s all of today. Quietly proud of you.");
    },
    startTimer: (label) => {
      dispatch({ type: "start-timer", label, until: Date.now() + FOCUS_MS });
      toast("25 minutes on the clock. Just the first step.");
    },
    moveCard: (space: SpaceId, id, col) => {
      const card = state.cards[space].find((each) => each.id === id);
      if (!card || card.col === col) return;
      const from = card.col;
      dispatch({ type: "card", space, id, col });
      toast(`Moved to ${COLUMNS[col] ?? ""}`, {
        action: {
          label: "Undo",
          onAction: () => {
            dispatch({ type: "card", space, id, col: from });
          },
        },
      });
    },
    clearSignal: (id) => {
      const index = state.signals.findIndex((each) => each.id === id);
      const signal = state.signals[index];
      if (!signal) return;
      dispatch({ type: "signal-remove", id });
      toast("Cleared", {
        action: {
          label: "Undo",
          onAction: () => {
            dispatch({ type: "signal-restore", signal, index });
          },
        },
      });
    },
    pullSignal: (id) => {
      dispatch({ type: "pull", id });
      toast("Pulled into your Today chat");
    },
    answerChip: (id, label) => {
      dispatch({ type: "chip", id, label, now: Date.now() });
    },
    engage: () => {
      dispatch({ type: "engage", now: Date.now() });
    },
    unlock: () => {
      dispatch({ type: "unlock" });
      toast("Unlocked. Logged as folded early.");
    },
    quit: () => {
      dispatch({ type: "lock-quit", now: Date.now() });
    },
    forget: (step) => {
      dispatch({ type: "forget", step });
      if (step === "yes") toast("Forgotten for good.");
    },
    reviewLater: () => {
      toast("Parked for your 15:00 review.");
    },
    whileIWait: () => {
      dispatch({ type: "offer-micro" });
    },
    sceneryEverywhere: (ids) => {
      dispatch({ type: "scenery-set", ids });
    },
    setSceneryOpen,
    sceneryOpen,
  };

  return <TodayContext value={{ state, dispatch, api }}>{children}</TodayContext>;
}
