import type { StreamRef } from "@liberty/domain";
import { createContext, useContext } from "react";
import type { ComponentType } from "react";
import type { OperatorPage } from "./operator-pages";

export interface DelegationRequest {
  readonly openDraft: (page: "responsibilities" | "automations", prompt: string) => void;
  readonly text: string;
  readonly stream: StreamRef;
  /** The id of this send. A retry carries the same one, so a delegation that already went through is not made twice. */
  readonly clientMessageId: string;
}

/**
 * What the operator surface plugs into the shell. The shell never imports it: `app.tsx` hands these in, so the
 * conversation can show the operator feed, the room can show a page, and an ordinary message can be offered for
 * delegation, while the operator code lives in `liber/` and can change without touching the shell.
 */
export interface OperatorSlots {
  readonly Panel: ComponentType<{ page: OperatorPage; stream: StreamRef }>;
  readonly Feed: ComponentType<{ stream: StreamRef }>;
  /** True when the operator took the message, so it is not also sent to chat. Never called for plans or temporary chats. */
  submitDelegation(request: DelegationRequest): Promise<boolean>;
}

const NONE: OperatorSlots = {
  Panel: () => null,
  Feed: () => null,
  submitDelegation: () => Promise.resolve(false),
};

const Slots = createContext<OperatorSlots>(NONE);

export const OperatorSlotsProvider = Slots.Provider;
export const useOperatorSlots = (): OperatorSlots => useContext(Slots);
