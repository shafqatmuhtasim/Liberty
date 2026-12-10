import { useLiberty } from "@liberty/client";
import { Button, FilterIcon, PlugIcon, RefreshIcon, SparkIcon } from "@liberty/ds";
import { useCallback, useEffect, useState } from "react";
import { useShell } from "../shell/context";
import { RoomIcon } from "../shell/icons";
import { RoomEmpty } from "../shell/parts";
import { useInboxRules } from "../shell/settings-api";
import { useSignals } from "../shell/signals";
import { syncConnectors, useSystemStatus } from "../shell/system";
import { HeaderAction, Workbench, WorkbenchBody, WorkbenchHeader } from "../shell/workbench";
import { ConnectorsTab } from "./connectors";
import { RulesTab } from "./rules";
import { Triage } from "./triage";

type InboxView = "triage" | "rules" | "connectors";

const VIEW_NAME: Readonly<Record<InboxView, string>> = { triage: "Triage", rules: "Rules", connectors: "Connectors" };

const ASK_TRIAGE =
  "Help me triage my inbox from card metadata only: which connectors and rules are firing, what is Now, and which cards I should pull in first. Don't read any card I haven't pulled in, and suggest any rule I should add or tighten.";

function SyncButton() {
  const store = useLiberty();
  const [busy, setBusy] = useState(false);
  return (
    <HeaderAction
      label={busy ? "Syncing…" : "Sync sources"}
      icon={
        <span className={busy ? "inline-grid animate-spin" : "inline-grid"}>
          <RefreshIcon />
        </span>
      }
      onClick={() => {
        if (busy) return;
        setBusy(true);
        void syncConnectors(store).finally(() => {
          setBusy(false);
        });
      }}
    />
  );
}

/** Rules and Connectors as two quiet icons in the header, each a switch into its own page and back. */
function ConfigActions({ view, onView }: { view: InboxView; onView: (view: InboxView) => void }) {
  const toggle = (next: InboxView) => () => {
    onView(view === next ? "triage" : next);
  };
  return (
    <>
      <HeaderAction label="Rules" icon={<FilterIcon />} pressed={view === "rules"} onClick={toggle("rules")} />
      <HeaderAction label="Connectors" icon={<PlugIcon />} pressed={view === "connectors"} onClick={toggle("connectors")} />
    </>
  );
}

/** Rules and Connectors as two labelled switches, in the footer on a phone where the header's actions hide. */
function ConfigButtons({ view, onView }: { view: InboxView; onView: (view: InboxView) => void }) {
  const toggle = (next: InboxView) => () => {
    onView(view === next ? "triage" : next);
  };
  return (
    <>
      <Button variant={view === "rules" ? "secondary" : "ghost"} size="sm" aria-pressed={view === "rules"} icon={<FilterIcon />} onClick={toggle("rules")}>
        Rules
      </Button>
      <Button variant={view === "connectors" ? "secondary" : "ghost"} size="sm" aria-pressed={view === "connectors"} icon={<PlugIcon />} onClick={toggle("connectors")}>
        Connectors
      </Button>
    </>
  );
}

/**
 * Inbox: a plain workbench with no picture. Triage is two panes edge to edge, the queue and the open card. Rules
 * and Connectors are pages of their own behind two quiet buttons in the header, with a back arrow before the title.
 */
export function InboxRoom() {
  const { setViewContext, ask } = useShell();
  const signals = useSignals();
  const inboxRules = useInboxRules();
  const [view, setView] = useState<InboxView>("triage");
  const now = signals.filter((signal) => signal.urgency === "now").length;
  const system = useSystemStatus();
  const connected = system?.connectors.some((connector) => connector.mode === "live") ?? false;

  useEffect(() => {
    setViewContext(view === "triage" ? { tab: VIEW_NAME.triage } : { tab: VIEW_NAME[view], itemTitle: null });
  }, [setViewContext, view]);

  const onFocus = useCallback(
    (title: string | null) => {
      setViewContext({ itemTitle: title });
    },
    [setViewContext],
  );

  const back = () => {
    setView("triage");
  };

  const triage = view === "triage";
  // Nothing to triage: one honest page in place of an empty queue beside an empty reading pane.
  const clear = triage && signals.length === 0;
  const meta = !triage || signals.length === 0 ? null : now > 0 ? `${String(now)} now` : `${String(signals.length)} waiting`;

  return (
    <Workbench flush={triage}>
      <WorkbenchHeader
        title={triage ? "Inbox" : VIEW_NAME[view]}
        icon={<RoomIcon room="inbox" />}
        {...(triage ? {} : { back: { label: "Back to Inbox", onClick: back } })}
        {...(meta ? { meta } : {})}
        actions={
          <>
            {view === "rules" || (clear && !connected) ? null : <SyncButton />}
            <ConfigActions view={view} onView={setView} />
            {triage && !clear ? <span aria-hidden="true" className="mx-1.5 h-5 w-px bg-line" /> : null}
            {triage && !clear ? (
              <Button
                variant="primary"
                size="sm"
                icon={<SparkIcon />}
                onClick={() => {
                  ask(ASK_TRIAGE);
                }}
              >
                Triage with Liber
              </Button>
            ) : null}
          </>
        }
      />
      {clear ? (
        <WorkbenchBody>
          {connected ? (
            <RoomEmpty title="Inbox is clear" line="Nothing from your connected sources is waiting on you." />
          ) : (
            <RoomEmpty title="No external sources connected yet" line="Connect GitHub, Gmail, Calendar or Discord and their cards land here, sealed and read-only until you pull one in.">
              <Button
                variant="primary"
                size="sm"
                icon={<PlugIcon />}
                onClick={() => {
                  setView("connectors");
                }}
              >
                Connect a source
              </Button>
            </RoomEmpty>
          )}
        </WorkbenchBody>
      ) : triage ? (
        <WorkbenchBody flush>
          <Triage
            signals={signals}
            onFocus={onFocus}
            footer={
              <div className="hidden gap-1 border-t border-line px-3 py-2.5 max-sheet:flex">
                <ConfigButtons view={view} onView={setView} />
              </div>
            }
          />
        </WorkbenchBody>
      ) : (
        <WorkbenchBody>
          <div key={view} className="arrive">
            {view === "rules" ? <RulesTab rules={inboxRules.rules} loading={inboxRules.loading} save={inboxRules.save} reload={inboxRules.reload} /> : <ConnectorsTab signals={signals} />}
          </div>
        </WorkbenchBody>
      )}
    </Workbench>
  );
}
