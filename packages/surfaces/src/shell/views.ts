import type { GauntletInput, GauntletStage, Outcome, Presence, Proposal, ProposalReason, ReplyPart, RoomId } from "@liberty/domain";
import type { ReactNode } from "react";

/** A React component as the coverage contract sees it (types-and-signatures.ts §11). */
export type Component<P> = (props: P) => ReactNode;

export type ProposalViews = { readonly [R in ProposalReason]: Component<{ readonly proposal: Proposal }> };
export type OutcomeViews = { readonly [K in Outcome["kind"]]: Component<Extract<Outcome, { kind: K }>> | "silent" };
export type PresenceViews = { readonly [P in Presence]: Component<unknown> };
export type GauntletViews = {
  readonly [S in GauntletStage["stage"]]: Component<{ readonly view: Extract<GauntletStage, { stage: S }>; send(input: GauntletInput): void }>;
};
export type PartViews = { readonly [P in ReplyPart["part"]]: Component<{ readonly part: Extract<ReplyPart, { part: P }> }> };
export type RoomViews = { readonly [R in RoomId]: Component<unknown> };
