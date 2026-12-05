import type { ComponentType } from "react";
import { BadgePage } from "./pages/badge-page";
import { ButtonPage } from "./pages/button-page";
import { CardPage } from "./pages/card-page";
import { CheckPage } from "./pages/check-page";
import { CommandBarPage } from "./pages/command-bar-page";
import { CounterPage } from "./pages/counter-page";
import { DotPage } from "./pages/dot-page";
import { FieldPage } from "./pages/field-page";
import { HoldButtonPage } from "./pages/hold-button-page";
import { IconButtonPage } from "./pages/icon-button-page";
import { KbdPage } from "./pages/kbd-page";
import { PillPage } from "./pages/pill-page";
import { RailItemPage } from "./pages/rail-item-page";
import { RingPage } from "./pages/ring-page";
import { SegmentedPage } from "./pages/segmented-page";
import { SwatchPage } from "./pages/swatch-page";
import { TilePage } from "./pages/tile-page";
import { TimelinePage } from "./pages/timeline-page";
import { ChipButtonPage } from "./pages/chip-button-page";
import { ComposerPage } from "./pages/composer-page";
import { DrawerPage } from "./pages/drawer-page";
import { MessagePage } from "./pages/message-page";
import { MarkPage } from "./pages/mark-page";
import { MonogramPage } from "./pages/monogram-page";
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
  { name: "badge", title: "Badge", summary: "A count in a pink pill, with a ring in the colour of the surface under it.", page: BadgePage },
  { name: "button", title: "Button", summary: "Runs an action. Six variants, five sizes, an icon, loading and a press shrink.", page: ButtonPage },
  { name: "card", title: "Card", summary: "A raised white card, or a pale inset well, with concentric corners.", page: CardPage },
  { name: "check", title: "Check", summary: "A round cobalt check. The tick arrives on a spring that never overshoots.", page: CheckPage },
  { name: "chip-button", title: "Chip button", summary: "A 32px quick reply under one of Liber's lines.", page: ChipButtonPage },
  { name: "command-bar", title: "Command bar", summary: "Jump to anything. Ctrl K opens it at once; a click lifts it in.", page: CommandBarPage },
  { name: "composer", title: "Composer", summary: "A text field, a voice toggle and send, with a live waveform while listening.", page: ComposerPage },
  { name: "counter", title: "Counter", summary: "A live number in Geist Pixel that ticks without moving its neighbours.", page: CounterPage },
  { name: "dot", title: "Dot", summary: "A small status dot: attention, accent, positive or live.", page: DotPage },
  { name: "drawer", title: "Drawer", summary: "The Liber panel: a side card, or a bottom sheet you drag away on a phone.", page: DrawerPage },
  { name: "field", title: "Field", summary: "A single-line pill field with a 3:1 ring, or pale on Lockdown's dark ground.", page: FieldPage },
  { name: "hold-button", title: "Hold button", summary: "A button you must hold for five seconds, with a danger fill that sweeps across.", page: HoldButtonPage },
  { name: "icon-button", title: "Icon button", summary: "A 34px button with an icon and a required label.", page: IconButtonPage },
  { name: "kbd", title: "Kbd", summary: "A key cap for a shortcut.", page: KbdPage },
  { name: "mark", title: "Mark", summary: "Liberty's and Liber's brand marks, in the colour of the text, or Liberty faceted.", page: MarkPage },
  { name: "message", title: "Message", summary: "Liber in a pale bubble, or you in a cobalt one, in Inter, with optional quick replies.", page: MessagePage },
  { name: "monogram", title: "Monogram", summary: "A tile for a space: its letter or an icon, solid cobalt when you are in it.", page: MonogramPage },
  { name: "pill", title: "Pill", summary: "The glass, solid and plain pills of the banner top bar.", page: PillPage },
  { name: "popover", title: "Popover", summary: "A panel that grows out of its trigger, with Escape and focus return.", page: PopoverPage },
  { name: "presence", title: "Presence", summary: "Liber's avatar, which shows Liber idle, thinking, listening or done, never a spinner.", page: PresencePage },
  { name: "proposal-card", title: "Proposal card", summary: "Something Liber found, with a primary and a ghost answer.", page: ProposalCardPage },
  { name: "rail-item", title: "Rail item", summary: "A 44px navigation button holding a tile, with a tooltip, a current state and a badge.", page: RailItemPage },
  { name: "receipt", title: "Receipt", summary: "What Liber did, with a way back.", page: ReceiptPage },
  { name: "ring", title: "Ring", summary: "A conic progress ring from 0 to 100.", page: RingPage },
  { name: "scenery", title: "Scenery banner", summary: "The banner across a room, in dark or light ink, and the picker that changes its picture.", page: SceneryBannerPage },
  { name: "segmented", title: "Segmented", summary: "One choice from a few, with a single thumb that slides.", page: SegmentedPage },
  { name: "swatch", title: "Swatch", summary: "A pressable chip of one colour token.", page: SwatchPage },
  { name: "thought", title: "Thought", summary: "A quiet pill that says how long Liber thought, with Liber's avatar.", page: ThoughtPage },
  { name: "tile", title: "Tile", summary: "A pressable raised card that lifts, shrinks on press and can be dragged.", page: TilePage },
  { name: "timeline", title: "Timeline", summary: "A vertical day list with a rail and a cobalt now row.", page: TimelinePage },
  { name: "toast", title: "Toast", summary: "A deep cobalt message at the top centre that closes itself, unless you hold it.", page: ToastPage },
  { name: "tooltip", title: "Tooltip", summary: "A label beside its trigger, with an instant hand-off between neighbours.", page: TooltipPage },
];
