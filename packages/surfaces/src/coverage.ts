import { NotYetRoom } from "./app";
import { InboxRoom } from "./inbox/inbox-room";
import { LearnRoom } from "./learn/learn-room";
import { GAUNTLET_VIEWS } from "./lockdown/gauntlet";
import { LockdownRoom } from "./lockdown/lockdown-room";
import { SettingsRoom } from "./settings/settings-room";
import { LiberRoom } from "./shell/liber-room";
import { OUTCOME_VIEWS } from "./shell/outcomes";
import { PRESENCE_VIEWS } from "./shell/presence";
import { PROPOSAL_VIEWS } from "./shell/proposals";
import { PART_VIEWS } from "./shell/reply-parts";
import type { GauntletViews, OutcomeViews, PartViews, PresenceViews, ProposalViews, RoomViews } from "./shell/views";
import { SpacesRoom } from "./spaces/spaces-room";
import { TodayRoom } from "./today/today-room";

export type { Component, GauntletViews, OutcomeViews, PartViews, PresenceViews, ProposalViews, RoomViews } from "./shell/views";

/**
 * The compile-time exhaustiveness gate (types-and-signatures.ts §11): every variant the domain can produce has a
 * view. Add a proposal reason, an outcome, a presence, a gauntlet stage, a reply part or a room to the domain
 * and this file stops compiling until the surfaces can show it.
 */
export interface SurfaceCoverage {
  readonly proposals: ProposalViews;
  readonly outcomes: OutcomeViews;
  readonly presence: PresenceViews;
  readonly gauntlet: GauntletViews;
  readonly parts: PartViews;
  readonly rooms: RoomViews;
}

export const SURFACE_COVERAGE: SurfaceCoverage = {
  proposals: PROPOSAL_VIEWS,
  outcomes: OUTCOME_VIEWS,
  presence: PRESENCE_VIEWS,
  gauntlet: GAUNTLET_VIEWS,
  parts: PART_VIEWS,
  rooms: {
    today: TodayRoom,
    space: SpacesRoom,
    thread: SpacesRoom,
    life: SpacesRoom,
    review: NotYetRoom,
    learn: LearnRoom,
    track: LearnRoom,
    inbox: InboxRoom,
    lockdown: LockdownRoom,
    gauntlet: LockdownRoom,
    settings: SettingsRoom,
    liber: LiberRoom,
    module_page: NotYetRoom,
    spotlight: NotYetRoom,
    denied: NotYetRoom,
  },
};
