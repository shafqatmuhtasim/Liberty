import { ClockIcon, DocIcon, GlobeIcon, LearnIcon, SparkIcon, SpacesIcon, WorkspaceTabs, cn } from "@liberty/ds";
import { useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { useShell } from "./context";
import { useOperatorSlots } from "./operator-slots";
import { SplitBrowser } from "./split-browser";
import { useSplit } from "./split-context";
import { isOperatorSplitTarget } from "./split-model";
import type { SplitTarget } from "./split-model";
import { SplitSpace } from "./split-space";
import { SplitTrace } from "./split-trace";
import { SplitTrack } from "./split-track";

const ICONS: Readonly<Record<SplitTarget["kind"], ReactNode>> = {
  artifact: <DocIcon />,
  browser: <GlobeIcon />,
  job: <ClockIcon />,
  run: <ClockIcon />,
  space: <SpacesIcon />,
  track: <LearnIcon />,
  skill: <SparkIcon />,
};

/** The same width as the `liber-split` breakpoint, below which the panel takes the whole room. */
const NARROW = "(width < 47.5625rem)";

function subscribeNarrow(listener: () => void): () => void {
  const query = window.matchMedia(NARROW);
  query.addEventListener("change", listener);
  return () => {
    query.removeEventListener("change", listener);
  };
}

const useNarrow = (): boolean =>
  useSyncExternalStore(
    subscribeNarrow,
    () => window.matchMedia(NARROW).matches,
    () => false,
  );

function TabView({ target }: { readonly target: SplitTarget }) {
  const { stream } = useShell();
  const { SplitContent } = useOperatorSlots();
  if (isOperatorSplitTarget(target)) return <SplitContent target={target} stream={stream} />;
  switch (target.kind) {
    case "space":
      return <SplitSpace id={target.id} eventId={target.eventId} />;
    case "track":
      return <SplitTrack id={target.id} subskillId={target.subskillId} />;
    case "run":
      return <SplitTrace id={target.id} streamKey={target.streamKey} />;
    case "browser":
      return <SplitBrowser id={target.id} />;
  }
}

/**
 * The tabbed panel beside the conversation. Every open tab stays mounted, so words typed into one are still there
 * after looking at another.
 */
export function SplitPane() {
  const split = useSplit();
  const narrow = useNarrow();
  const { tabs, activeKey } = split;
  if (tabs.length === 0 || activeKey === null) return null;
  return (
    <section aria-label="Side panel" className="flex min-h-0 min-w-0 flex-1 flex-col border-s border-line bg-canvas pane-in max-liber-split:border-s-0">
      <WorkspaceTabs
        tabs={tabs.map((tab) => ({ key: tab.key, title: tab.title, icon: ICONS[tab.target.kind] }))}
        activeKey={activeKey}
        onSelect={split.activateSplitTab}
        onClose={split.closeSplitTab}
        onExpand={() => {
          split.expandSplitTab(activeKey);
        }}
        onCloseAll={split.closeAllSplitTabs}
        {...(narrow ? { onBack: split.closeAllSplitTabs, backLabel: "Back to chat" } : {})}
      />
      {tabs.map((tab) => (
        <div
          key={tab.key}
          role="tabpanel"
          aria-label={tab.title}
          className={cn("flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto scrollbar-quiet", tab.key !== activeKey && "hidden")}
        >
          <TabView target={tab.target} />
        </div>
      ))}
    </section>
  );
}
