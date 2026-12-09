import { useLiberty } from "@liberty/client";
import { Button, Dot, EXIT_MS, Kbd, NavItem, Popover, RailItem } from "@liberty/ds";
import { SlidersHorizontalIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useShell } from "./context";
import { Tag } from "./parts";
import { CONNECTOR_NAME, agentName, syncConnectors, useSystemStatus } from "./system";
import type { AgentPresence, ConnectorStatus, SystemStatus } from "./system";
import { hhmm } from "./time";

const KNOWN_CONNECTORS = Object.keys(CONNECTOR_NAME);

const AGENT_STATE: Readonly<Record<AgentPresence["state"], string>> = {
  working: "Working",
  waiting: "Waiting on you",
  idle: "Idle",
  done: "Done",
};

/** "agy-acp" reads as "agy acp". */
const backendWords = (id: string) => id.replace(/[-_]/g, " ");

function at(iso: string | null): string | null {
  if (iso === null) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : hhmm(ms);
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="border-t border-line px-2.5 pt-2.5 pb-3 first-of-type:border-t-0">
      <div className="mb-1.5 flex min-h-6 items-center justify-between gap-2">
        <h3 className="text-caption font-medium text-ink-3">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function Row({ lead, name, note, end }: { lead?: ReactNode; name: string; note?: string | null; end?: ReactNode }) {
  return (
    <li className="flex min-h-8 items-center gap-2.5 py-1 text-label">
      {lead === undefined ? null : <span className="grid w-2 shrink-0 place-items-center">{lead}</span>}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-ink">{name}</span>
        {note ? <span className="block truncate text-caption text-ink-3">{note}</span> : null}
      </span>
      {end}
    </li>
  );
}

function Quiet({ children }: { children: ReactNode }) {
  return <p className="py-1 text-label text-ink-3">{children}</p>;
}

function LiberBrain({ status }: { status: SystemStatus }) {
  const { backends, quarantined } = status.liber;
  if (backends.length === 0) return <Quiet>No backend is answering yet.</Quiet>;
  return (
    <ol className="flex flex-col">
      {backends.map((backend, index) => {
        const resting = quarantined.includes(backend);
        return (
          <Row
            key={backend}
            lead={<Dot variant={resting ? "attention" : "positive"} />}
            name={backendWords(backend)}
            note={resting ? "Resting after errors" : index === 0 ? "Answers first" : "Steps in if the one above fails"}
          />
        );
      })}
    </ol>
  );
}

function Agents({ agents }: { agents: readonly AgentPresence[] }) {
  if (agents.length === 0) return <Quiet>No desktop hooks reporting yet.</Quiet>;
  return (
    <ul className="flex flex-col">
      {agents.map((agent) => (
        <Row
          key={agent.agent}
          lead={agent.state === "working" ? <Dot variant="live" /> : agent.state === "waiting" ? <Dot variant="attention" /> : null}
          name={agentName(agent.agent)}
          note={agent.summary || null}
          end={<span className="shrink-0 text-caption text-ink-3">{AGENT_STATE[agent.state]}</span>}
        />
      ))}
    </ul>
  );
}

function Connectors({ connectors }: { connectors: readonly ConnectorStatus[] }) {
  const ids = [...KNOWN_CONNECTORS, ...connectors.map((each) => each.id).filter((id) => !KNOWN_CONNECTORS.includes(id))];
  return (
    <ul className="flex flex-col">
      {ids.map((id) => {
        const connector = connectors.find((each) => each.id === id);
        const synced = at(connector?.lastSyncAt ?? null);
        return (
          <Row
            key={id}
            name={CONNECTOR_NAME[id] ?? id}
            note={synced ? `Synced ${synced}` : connector ? "Not synced yet" : "Not on this server"}
            end={connector ? <Tag tone={connector.mode === "live" ? "accent" : "plain"}>{connector.mode === "live" ? "Live" : "Starter"}</Tag> : null}
          />
        );
      })}
    </ul>
  );
}

function Guard({ lockdown }: { lockdown: SystemStatus["lockdown"] }) {
  const replica = at(lockdown.lastReplicaAt);
  if (lockdown.guardConnected) {
    return (
      <Row
        lead={<Dot variant="positive" />}
        name="PC Guard connected"
        note={[lockdown.guardDevice, replica ? `Checked in ${replica}` : null].filter(Boolean).join(" · ") || null}
      />
    );
  }
  if (lockdown.mode === "simulate") return <Row lead={<Dot variant="accent" />} name="Simulated (dev)" note="Locks are acted out here; no PC enforces them." />;
  return <Row lead={<Dot variant="attention" />} name="PC Guard offline" note={replica ? `Last checked in ${replica}` : "It hasn’t checked in yet."} />;
}

function Shortcuts() {
  return (
    <ul className="flex flex-col">
      <Row name="Search and jump" end={<Kbd>Ctrl K</Kbd>} />
      <Row name="Show or hide Liber" end={<Kbd>Ctrl L</Kbd>} />
      <Row name="Fold the sidebar" end={<Kbd>Ctrl \</Kbd>} />
      <Row name="Open Settings" end={<Kbd>Ctrl ,</Kbd>} />
      <Row name="Grade a drill card in Learn" end={<Kbd>1–4</Kbd>} />
    </ul>
  );
}

/** What the server reports about Liber, the guard, the connectors and any coding agents, plus the shortcuts. */
export function SystemPanel({ status, onOpenSettings }: { status: SystemStatus | null; onOpenSettings?: () => void }) {
  const store = useLiberty();
  const [syncing, setSyncing] = useState(false);
  const sync = () => {
    setSyncing(true);
    void syncConnectors(store).finally(() => {
      setSyncing(false);
    });
  };
  const checked = status ? at(status.at) : null;
  return (
    <>
      <Popover.Header title="System" meta={status === null ? "Server not reachable" : checked ? `Checked ${checked}` : undefined} />
      {status === null ? (
        <Section title="Status">
          <Quiet>Liberty’s server isn’t answering. What you do still saves here and syncs when it’s back.</Quiet>
        </Section>
      ) : (
        <>
          <Section title="Liber brain">
            <LiberBrain status={status} />
          </Section>
          <Section title="Coding agents">
            <Agents agents={status.agents} />
          </Section>
          <Section
            title="Connectors"
            action={
              <Button variant="ghost" size="xs" loading={syncing} onClick={sync}>
                Sync now
              </Button>
            }
          >
            <Connectors connectors={status.connectors} />
          </Section>
          <Section title="Desktop guard">
            <Guard lockdown={status.lockdown} />
          </Section>
        </>
      )}
      <Section title="Shortcuts">
        <Shortcuts />
      </Section>
      {onOpenSettings ? (
        <div className="border-t border-line px-2 pt-2 pb-1">
          <Button variant="secondary" size="sm" icon={<SlidersHorizontalIcon />} onClick={onOpenSettings} className="w-full">
            Open AI & Persona Settings
          </Button>
        </div>
      ) : null}
    </>
  );
}

/** The foot of the rail: System, a calm row (or a rail button when the sidebar is folded) that opens the status of everything behind Liberty. */
export function SystemNavItem({ compact = false }: { compact?: boolean }) {
  const { systemAsks, go } = useShell();
  const status = useSystemStatus();
  const [open, setOpen] = useState(false);
  const seen = useRef(systemAsks);

  // Asked from the spotlight: open once whatever just closed has gone and handed focus back.
  useEffect(() => {
    if (seen.current === systemAsks) return;
    seen.current = systemAsks;
    const handle = window.setTimeout(() => {
      setOpen(true);
    }, EXIT_MS);
    return () => {
      window.clearTimeout(handle);
    };
  }, [systemAsks]);

  const openSettings = () => {
    setOpen(false);
    go("settings");
  };

  return (
    <Popover
      label="System"
      size="md"
      side={compact ? "right" : "top"}
      align={compact ? "end" : "start"}
      open={open}
      onOpenChange={setOpen}
      trigger={compact ? <RailItem label="System" tile={false} icon={<SlidersHorizontalIcon />} /> : <NavItem label="System" icon={<SlidersHorizontalIcon size={17} />} />}
    >
      <SystemPanel status={status} onOpenSettings={openSettings} />
    </Popover>
  );
}
