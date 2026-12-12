import type { ComponentType } from "react";
import { BadgePage } from "./pages/badge-page";
import { ButtonPage } from "./pages/button-page";
import { CardPage } from "./pages/card-page";
import { CheckPage } from "./pages/check-page";
import { CommandBarPage } from "./pages/command-bar-page";
import { CounterPage } from "./pages/counter-page";
import { DotPage } from "./pages/dot-page";
import { DotMatrixPage } from "./pages/dot-matrix-page";
import { MeterPage } from "./pages/meter-page";
import { SlideSwitchPage } from "./pages/slide-switch-page";
import { SpaceMarkPage } from "./pages/space-mark-page";
import { SpaceOrbPage } from "./pages/space-orb-page";
import { FieldPage } from "./pages/field-page";
import { HoldButtonPage } from "./pages/hold-button-page";
import { IconButtonPage } from "./pages/icon-button-page";
import { KbdPage } from "./pages/kbd-page";
import { PillPage } from "./pages/pill-page";
import { RailItemPage } from "./pages/rail-item-page";
import { RingPage } from "./pages/ring-page";
import { SegmentedPage } from "./pages/segmented-page";
import { SwatchPage } from "./pages/swatch-page";
import { TextShimmerPage } from "./pages/text-shimmer-page";
import { TilePage } from "./pages/tile-page";
import { TimelinePage } from "./pages/timeline-page";
import { ChipButtonPage } from "./pages/chip-button-page";
import { ComposerPage } from "./pages/composer-page";
import { DrawerPage } from "./pages/drawer-page";
import { MessagePage } from "./pages/message-page";
import { MarkPage } from "./pages/mark-page";
import { MonogramPage } from "./pages/monogram-page";
import { NavItemPage } from "./pages/nav-item-page";
import { PopoverPage } from "./pages/popover-page";
import { PresencePage } from "./pages/presence-page";
import { ProposalCardPage } from "./pages/proposal-card-page";
import { ReceiptPage } from "./pages/receipt-page";
import { SceneryBannerPage } from "./pages/scenery-page";
import { ThoughtPage } from "./pages/thought-page";
import { ToastPage } from "./pages/toast-page";
import { TooltipPage } from "./pages/tooltip-page";

export interface CatalogueEntry {
  /** URL slug and ds file name, kebab-case: #/component/<name>. */
  name: string;
  title: string;
  summary: string;
  /** The page that shows every state of the component. */
  page: ComponentType;
}

/** One entry per ds primitive, alphabetical, added as each is built (spec section 4). */
export const registry: readonly CatalogueEntry[] = [
  { name: "badge", title: "Badge", summary: "A count in a small charcoal pill, with a ring in the colour of the surface under it.", page: BadgePage },
  { name: "button", title: "Button", summary: "Runs an action. Six variants, five sizes, an icon, loading and a press shrink.", page: ButtonPage },
  { name: "card", title: "Card", summary: "A raised white card, a pale inset surface or a recessed instrument well, with concentric corners.", page: CardPage },
  { name: "check", title: "Check", summary: "A cupped check that fills with charcoal. The tick arrives on a spring that never overshoots.", page: CheckPage },
  { name: "chip-button", title: "Chip button", summary: "A 32px quick reply under one of Liber's lines.", page: ChipButtonPage },
  { name: "command-bar", title: "Command bar", summary: "Jump to anything. Ctrl K opens it at once; a click lifts it in.", page: CommandBarPage },
  { name: "composer", title: "Composer", summary: "A text field over a quiet bar of controls and send, with room above for the context that goes with a message.", page: ComposerPage },
  { name: "counter", title: "Counter", summary: "A live number in Inter that ticks without moving its neighbours.", page: CounterPage },
  { name: "dot", title: "Dot", summary: "A small status dot: attention, accent, positive or live.", page: DotPage },
  { name: "dot-matrix", title: "Dot matrix", summary: "A fine dot-matrix display of live activity in a recessed well.", page: DotMatrixPage },
  { name: "drawer", title: "Drawer", summary: "The Liber panel: a side card, or a bottom sheet you drag away on a phone.", page: DrawerPage },
  { name: "field", title: "Field", summary: "A single-line field with a 3:1 outline, or the dark well you type a confession into.", page: FieldPage },
  { name: "hold-button", title: "Hold button", summary: "A button you must hold for ten seconds, with a danger fill that sweeps across.", page: HoldButtonPage },
  { name: "icon-button", title: "Icon button", summary: "A 34px button with an icon and a required label.", page: IconButtonPage },
  { name: "kbd", title: "Kbd", summary: "A key cap for a shortcut.", page: KbdPage },
  { name: "mark", title: "Mark", summary: "Logo B1: Liberty's six petals and Liber's three, in the colour of the text.", page: MarkPage },
  { name: "message", title: "Message", summary: "Liber speaking plainly under its bloom, or you in a pale bubble, with optional quick replies.", page: MessagePage },
  { name: "meter", title: "Meter", summary: "A recessed well of dot-screen terracotta cells for sleep, focus or a Lockdown session, with an optional needle.", page: MeterPage },
  { name: "monogram", title: "Monogram", summary: "A tile for a space: its letter, an icon or its orb, charcoal when you are in it.", page: MonogramPage },
  { name: "nav-item", title: "Nav item", summary: "One place in the navigation as words: a sidebar row, or a tab with its icon over its name.", page: NavItemPage },
  { name: "pill", title: "Pill", summary: "The glass, solid and plain pills of the banner top bar.", page: PillPage },
  { name: "popover", title: "Popover", summary: "A panel that grows out of its trigger, with Escape and focus return.", page: PopoverPage },
  { name: "presence", title: "Presence", summary: "Liber's avatar, which shows Liber idle, thinking, listening, watching or done, never a spinner.", page: PresencePage },
  { name: "proposal-card", title: "Proposal card", summary: "Something Liber found, with a primary and a ghost answer.", page: ProposalCardPage },
  { name: "rail-item", title: "Rail item", summary: "A 44px navigation button holding a tile or a space's orb, with a tooltip, a current state and a badge.", page: RailItemPage },
  { name: "receipt", title: "Receipt", summary: "What Liber did, with a way back.", page: ReceiptPage },
  { name: "ring", title: "Ring", summary: "A conic progress ring from 0 to 100.", page: RingPage },
  { name: "scenery", title: "Scenery banner", summary: "The banner across a room, in dark or light ink, and the picker that changes its picture.", page: SceneryBannerPage },
  { name: "segmented", title: "Segmented", summary: "One choice from a few, with a single thumb that slides.", page: SegmentedPage },
  { name: "slide-switch", title: "Slide switch", summary: "Lockdown's breaker: a knurled metal knob in a black slot, with an ember lamp.", page: SlideSwitchPage },
  { name: "space-mark", title: "Space mark", summary: "A Space as its first letter or a picked icon, in a tile tinted with its hue.", page: SpaceMarkPage },
  { name: "space-orb", title: "Space orb", summary: "An organic luminous orb for a space, built in or at any hue.", page: SpaceOrbPage },
  { name: "swatch", title: "Swatch", summary: "A pressable chip of one colour token.", page: SwatchPage },
  { name: "text-shimmer", title: "Text shimmer", summary: "Words with a quiet light crossing them while something is happening.", page: TextShimmerPage },
  { name: "thought", title: "Thought", summary: "What Liber is doing or did: a blooming avatar, a shimmer and the steps on a hairline rail.", page: ThoughtPage },
  { name: "tile", title: "Tile", summary: "A pressable raised card that lifts, eases down on press and can be dragged.", page: TilePage },
  { name: "timeline", title: "Timeline", summary: "A vertical day list with a rail and a terracotta now row.", page: TimelinePage },
  { name: "toast", title: "Toast", summary: "A deep charcoal message at the top centre that closes itself, unless you hold it.", page: ToastPage },
  { name: "tooltip", title: "Tooltip", summary: "A label beside its trigger, with an instant hand-off between neighbours.", page: TooltipPage },
];
