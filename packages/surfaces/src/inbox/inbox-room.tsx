import { useLiberty } from "@liberty/client";
import { Button, IconButton, Monogram } from "@liberty/ds";
import { ArrowLeftIcon, ArrowsClockwiseIcon, FunnelSimpleIcon, PlugsConnectedIcon, SparkleIcon } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";
import { useShell } from "../shell/context";
import { RoomIcon } from "../shell/icons";
import { Tag } from "../shell/parts";
import { useInboxRules } from "../shell/settings-api";
import { useSignals } from "../shell/signals";
import { syncConnectors } from "../shell/system";
import { Workbench, WorkbenchBody, WorkbenchHeader } from "../shell/workbench";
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
      Sync
    </Button>
  );
}

/** Rules and Connectors as two quiet switches into their own page, and back. */
function ConfigButtons({ view, onView }: { view: InboxView; onView: (view: InboxView) => void }) {
  const toggle = (next: InboxView) => () => {
    onView(view === next ? "triage" : next);
  };
  return (
    <>
      <Button variant={view === "rules" ? "secondary" : "ghost"} size="sm" aria-pressed={view === "rules"} icon={<FunnelSimpleIcon />} onClick={toggle("rules")}>
        Rules
      </Button>
      <Button variant={view === "connectors" ? "secondary" : "ghost"} size="sm" aria-pressed={view === "connectors"} icon={<PlugsConnectedIcon />} onClick={toggle("connectors")}>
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

  const subtitle =
    view === "rules"
      ? "Sort incoming signals into Now, Soon or FYI."
      : view === "connectors"
        ? "Sync status and webhook endpoints."
        : signals.length === 0
          ? "Inbox zero."
          : `${String(signals.length)} waiting`;

  const triage = view === "triage";
  const mark = (
    <Monogram size="md" current>
      <RoomIcon room="inbox" size={20} />
    </Monogram>
  );

  return (
    <Workbench flush={triage}>
      <WorkbenchHeader
        title={triage ? "Inbox" : VIEW_NAME[view]}
        leading={
          triage ? (
            mark
          ) : (
            <span className="flex items-center gap-2">
              <IconButton label="Back to Inbox" icon={<ArrowLeftIcon />} onClick={back} />
              {mark}
            </span>
          )
        }
        meta={triage && now > 0 ? <Tag tone="accent">{now} now</Tag> : null}
        subtitle={subtitle}
        actions={
          <>
            <ConfigButtons view={view} onView={setView} />
            {view === "rules" ? null : <span aria-hidden="true" className="mx-1 h-5 w-px bg-line" />}
            {view === "rules" ? null : <SyncButton />}
            {triage ? (
              <Button
                variant="primary"
                size="sm"
                icon={<SparkleIcon />}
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
      {triage ? (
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
