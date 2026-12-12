// The design system's full stylesheet, plus a scan of every surface, in one Tailwind build. An app that renders
// <LibertyApp /> gets the whole look without depending on @liberty/ds itself.
import "./styles.css";

export { LibertyApp, NotYetRoom } from "./app";
export type { LibertyAppProps } from "./app";
export { ModuleBlockSlot, ModuleRegistryProvider, useModuleBlock } from "./shell/modules";
export type { ModuleBlock, ModuleBlockRegistry, ModuleBlockSlotProps } from "./shell/modules";
export { useSystemStatus } from "./shell/system";
export type { AgentPresence, ConnectorStatus, SystemStatus } from "./shell/system";
export { SURFACE_COVERAGE } from "./coverage";
export type { Component, GauntletViews, OutcomeViews, PartViews, PresenceViews, ProposalViews, RoomViews, SurfaceCoverage } from "./coverage";
export { DecisionsPanel, prefillFromReview, streamRefOf } from "./liber/decisions";
export type { CrmDraftPrefill, DecisionsPanelProps, ReviewItemLike } from "./liber/decisions";
export { InertText } from "./shell/inert-text";
export type { InertTextProps } from "./shell/inert-text";
export { TodayRoom } from "./today/today-room";
export { SpacesRoom } from "./spaces/spaces-room";
export { LearnRoom } from "./learn/learn-room";
export { InboxRoom } from "./inbox/inbox-room";
export { LockdownRoom } from "./lockdown/lockdown-room";
export { SettingsRoom } from "./settings/settings-room";
export { AutomationsPanel, ResponsibilitiesPanel } from "./liber/responsibilities";
export type { AutomationsPanelProps, ResponsibilitiesPanelProps } from "./liber/responsibilities";
