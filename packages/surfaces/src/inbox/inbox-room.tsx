import { useLiberty } from "@liberty/client";
import { Button, Monogram, TabPanel } from "@liberty/ds";
import type { TabItem } from "@liberty/ds";
import { ArrowsClockwiseIcon, FunnelSimpleIcon, PlugsConnectedIcon, SparkleIcon, TrayIcon } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";
import { SyncPill } from "../shell/chrome";
import { useShell } from "../shell/context";
import { RoomIcon } from "../shell/icons";
import { Tag } from "../shell/parts";
import { useInboxRules } from "../shell/settings-api";
import { useSignals } from "../shell/signals";
import { CONNECTOR_NAME, syncConnectors, useSystemStatus } from "../shell/system";
import { Workbench, WorkbenchBody, WorkbenchHeader } from "../shell/workbench";
import { ConnectorsTab } from "./connectors";
import { RulesTab } from "./rules";
import { Triage } from "./triage";

type InboxTab = "triage" | "rules" | "connectors";

const TABS_ID = "inbox";
const TAB_KEY = "liberty.inbox.tab";
const TAB_NAME: Readonly<Record<InboxTab, string>> = { triage: "Triage", rules: "Rules", connectors: "Connectors" };
const isInboxTab = (id: string | null): id is InboxTab => id === "triage" || id === "rules" || id === "connectors";

const ASK_TRIAGE =
  "Help me triage my inbox from card metadata only: which connectors and rules are firing, what is Now, and which cards I should pull in first. Don't read any card I haven't pulled in, and suggest any rule I should add or tighten.";

/** The tab you were on, kept on this device between visits. */
function useInboxTab(): [InboxTab, (tab: InboxTab) => void] {
  const [tab, setTab] = useState<InboxTab>(() => {
    try {
      const saved = window.localStorage.getItem(TAB_KEY);
      return isInboxTab(saved) ? saved : "triage";
    } catch {
      return "triage";
    }
  });
  const choose = (next: InboxTab) => {
    setTab(next);
    try {
      window.localStorage.setItem(TAB_KEY, next);
    } catch {
      // A remembered tab is a convenience; the room works without it.
    }
  };
  return [tab, choose];
}

function SyncButton() {
  const store = useLiberty();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="secondary"
      size="sm"
      loading={busy}
      icon={<ArrowsClockwiseIcon />}
      onClick={() => {
        setBusy(true);
        void syncConnectors(store).finally(() => {
          setBusy(false);
        });
      }}
    >
      Sync connectors
    </Button>
  );
}

/**
 * Inbox: a plain workbench with no picture. Triage is three panes edge to edge (filters, the queue and the open
 * card); Rules is the triage rules you keep on the server; Connectors is every mirror and its webhook.
 */
export function InboxRoom() {
  const { setViewContext, ask } = useShell();
  const signals = useSignals();
  const inboxRules = useInboxRules();
  const status = useSystemStatus();
  const [tab, setTab] = useInboxTab();
  const now = signals.filter((signal) => signal.urgency === "now").length;
  const connectors = new Set([...Object.keys(CONNECTOR_NAME), ...(status?.connectors ?? []).map((each) => each.id)]).size;

  useEffect(() => {
    setViewContext(tab === "triage" ? { tab: TAB_NAME.triage } : { tab: TAB_NAME[tab], itemTitle: null });
  }, [setViewContext, tab]);

  const onFocus = useCallback(
    (title: string | null) => {
      setViewContext({ itemTitle: title });
    },
    [setViewContext],
  );

  const items: TabItem[] = [
    { id: "triage", label: TAB_NAME.triage, icon: <TrayIcon />, count: signals.length, dot: now > 0, dotLabel: `${String(now)} need you now` },
    { id: "rules", label: TAB_NAME.rules, icon: <FunnelSimpleIcon />, count: inboxRules.rules.length },
    { id: "connectors", label: TAB_NAME.connectors, icon: <PlugsConnectedIcon />, count: connectors },
  ];

  const subtitle =
    tab === "rules"
      ? "The rules that sort every card into Now, Soon or FYI."
      : tab === "connectors"
        ? "Every mirror, its last sync and where its webhook lands."
        : now > 0
          ? `${String(now)} ${now === 1 ? "thing needs" : "things need"} you now. The rest can wait.`
          : "Nothing urgent. The rest can wait.";

  return (
    <Workbench flush={tab === "triage"}>
      <WorkbenchHeader
        title="Inbox"
        leading={
          <Monogram size="md" current>
            <RoomIcon room="inbox" size={20} />
          </Monogram>
        }
        meta={now > 0 ? <Tag tone="accent">{now} now</Tag> : null}
        subtitle={subtitle}
        actions={
          <>
            <SyncPill />
            <SyncButton />
            <Button
              variant="primary"
              size="sm"
              icon={<SparkleIcon />}
              onClick={() => {
                ask(ASK_TRIAGE);
              }}
            >
              Ask Liber to triage
            </Button>
          </>
        }
        tabs={{
          id: TABS_ID,
          label: "Inbox sections",
          items,
          value: tab,
          onValueChange: (id) => {
            if (isInboxTab(id)) setTab(id);
          },
        }}
      />
      {tab === "triage" ? (
        <WorkbenchBody flush>
          <TabPanel tabs={TABS_ID} value="triage" className="flex min-h-0 w-full flex-1">
            <Triage signals={signals} onFocus={onFocus} />
          </TabPanel>
        </WorkbenchBody>
      ) : (
        <WorkbenchBody>
          <TabPanel tabs={TABS_ID} value={tab}>
            <div key={tab} className="arrive">
              {tab === "rules" ? <RulesTab rules={inboxRules.rules} loading={inboxRules.loading} save={inboxRules.save} reload={inboxRules.reload} /> : <ConnectorsTab signals={signals} />}
            </div>
          </TabPanel>
        </WorkbenchBody>
      )}
    </Workbench>
  );
}
