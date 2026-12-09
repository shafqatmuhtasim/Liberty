import { Button, Card, Field, IconButton, Select, Switch, cn, toast } from "@liberty/ds";
import { FunnelSimpleIcon, PlusIcon, ShieldCheckIcon, TrashIcon } from "@phosphor-icons/react";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { Empty, Tag } from "../shell/parts";
import type { InboxRuleEntry } from "../shell/settings-api";
import { SOURCE_META, URGENCIES, URGENCY, sourceLook } from "../shell/signals";
import { WorkbenchSection } from "../shell/workbench";

type MatchType = InboxRuleEntry["matchType"];
type RuleUrgency = InboxRuleEntry["urgency"];

const list = (value: string) =>
  value
    .split(",")
    .map((each) => each.trim())
    .filter(Boolean)
    .join(", ");

/** Each condition: its name in the picker, an example for the field, and how a saved rule reads back. */
const MATCH: Readonly<Record<MatchType, { readonly label: string; readonly placeholder: string; readonly words: (value: string) => string }>> = {
  mentions_me: { label: "Mentions me", placeholder: "@me, @radif", words: (value) => `Mentions ${list(value) || "me"}` },
  sender_vip: { label: "VIP sender", placeholder: "vip, founder@example.com", words: (value) => `VIP sender · ${list(value)}` },
  sender_client: { label: "Client sender", placeholder: "client, @acme.com", words: (value) => `Client sender · ${list(value)}` },
  keyword: { label: "Keyword", placeholder: "bug, outage, refund", words: (value) => `Says ${list(value)}` },
  tag: { label: "Tag", placeholder: "digest, changelog", words: (value) => `Tagged ${list(value)}` },
  awaiting_me: { label: "Awaiting me", placeholder: "reply needed", words: () => "Waiting on my reply" },
  deadline_hours: { label: "Deadline within hours", placeholder: "12", words: (value) => `Due within ${value.trim() || "?"}h` },
};

const MATCH_TYPES = Object.keys(MATCH) as MatchType[];
const isMatchType = (value: string): value is MatchType => MATCH_TYPES.some((each) => each === value);
const isUrgency = (value: string): value is RuleUrgency => value === "now" || value === "soon" || value === "fyi";

const CONNECTOR_OPTIONS = [
  { value: "all", label: "All connectors" },
  ...Object.entries(SOURCE_META).map(([id, look]) => ({ value: id, label: look.name })),
];

function ConnectorBadge({ connector }: { connector: string }) {
  if (connector === "all") return <Tag>All connectors</Tag>;
  const look = sourceLook(connector);
  const Icon = look.icon;
  return <Tag icon={<Icon size={12} />}>{look.name}</Tag>;
}

function Labelled({ id, label, children, className }: { id: string; label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-caption font-medium text-ink-3">
        {label}
      </label>
      {children}
    </div>
  );
}

/** A new rule in one row of fields: its name, how urgent, what it matches and on which connector. */
function NewRule({ onAdd, onCancel }: { onAdd: (rule: InboxRuleEntry) => void; onCancel: () => void }) {
  const id = useId();
  const [name, setName] = useState("");
  const [urgency, setUrgency] = useState<RuleUrgency>("soon");
  const [matchType, setMatchType] = useState<MatchType>("keyword");
  const [value, setValue] = useState("");
  const [connector, setConnector] = useState("all");
  const needsValue = matchType !== "awaiting_me" && matchType !== "mentions_me";
  const ready = name.trim().length > 0 && (!needsValue || value.trim().length > 0) && (matchType !== "deadline_hours" || Number(value) > 0);

  return (
    <div className="arrive">
      <Card padding="none">
        <form
          aria-label="New triage rule"
          className="flex flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            if (!ready) return;
            onAdd({ id: `rule-${Date.now().toString(36)}`, name: name.trim(), urgency, matchType, value: value.trim(), connector, enabled: true });
          }}
        >
          <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,0.7fr)_minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1fr)] gap-3 px-5 pt-4.5 pb-5 @max-room/horizon:grid-cols-2 @max-room-narrow/horizon:grid-cols-1">
            <Labelled id={`${id}-name`} label="Rule name">
              <Field
                id={`${id}-name`}
                label="Rule name"
                placeholder="Checkout alerts"
                autoComplete="off"
                maxLength={80}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                }}
                className="w-full"
              />
            </Labelled>
            <Labelled id={`${id}-urgency`} label="Urgency">
              <Select
                id={`${id}-urgency`}
                label="Urgency"
                value={urgency}
                options={URGENCIES.map((each) => ({ value: each, label: URGENCY[each].label }))}
                onValueChange={(next) => {
                  if (isUrgency(next)) setUrgency(next);
                }}
                className="w-full"
              />
            </Labelled>
            <Labelled id={`${id}-match`} label="When it">
              <Select
                id={`${id}-match`}
                label="Match condition"
                value={matchType}
                options={MATCH_TYPES.map((each) => ({ value: each, label: MATCH[each].label }))}
                onValueChange={(next) => {
                  if (isMatchType(next)) setMatchType(next);
                }}
                className="w-full"
              />
            </Labelled>
            <Labelled id={`${id}-value`} label={matchType === "deadline_hours" ? "Hours" : "Matches"}>
              <Field
                id={`${id}-value`}
                label="Match value"
                placeholder={MATCH[matchType].placeholder}
                autoComplete="off"
                inputMode={matchType === "deadline_hours" ? "numeric" : "text"}
                maxLength={160}
                value={value}
                onChange={(event) => {
                  setValue(matchType === "deadline_hours" ? event.target.value.replace(/[^\d]/g, "").slice(0, 3) : event.target.value);
                }}
                className="w-full"
              />
            </Labelled>
            <Labelled id={`${id}-connector`} label="On">
              <Select
                id={`${id}-connector`}
                label="Connector"
                value={connector}
                options={CONNECTOR_OPTIONS}
                onValueChange={setConnector}
                className="w-full"
              />
            </Labelled>
          </div>
          <div className="flex flex-wrap items-center gap-3 border-t border-line bg-wash px-5 py-3">
            <p className="min-w-0 flex-1 text-label text-ink-3">
              {name.trim() ? (
                <>
                  <span className="font-medium text-ink-2">{name.trim()}</span> · {MATCH[matchType].words(value)} → {URGENCY[urgency].label}
                </>
              ) : (
                "Name it for what it catches, so a card can say which rule sent it."
              )}
            </p>
            <Button variant="ghost" size="sm" onClick={onCancel}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={!ready}>
              Save rule
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}

/** One rule as a line on the instrument: on or off, what it is called and catches, where, and how urgent that makes a card. */
function RuleRow({ rule, onToggle, onRemove }: { rule: InboxRuleEntry; onToggle: (on: boolean) => void; onRemove: () => void }) {
  const urgency = URGENCY[rule.urgency];
  return (
    <li className={cn("arrive flex min-h-16 items-center gap-4 border-t border-line py-3 ps-5 pe-3 first:border-t-0 max-sheet:gap-3 max-sheet:ps-3.5", !rule.enabled && "bg-wash")}>
      <Switch label={`${rule.name} is on`} size="sm" checked={rule.enabled} onCheckedChange={onToggle} />
      <div className="min-w-0 flex-1">
        <p className={cn("truncate text-body-sm font-medium", rule.enabled ? "text-ink" : "text-ink-3")}>{rule.name}</p>
        <p className="mt-1 flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="inline-flex h-5.5 min-w-0 items-center gap-1.25 rounded-full bg-sunken px-2 text-caption text-ink-2 shadow-hairline">
            <FunnelSimpleIcon size={11} aria-hidden="true" className="shrink-0" />
            <span className="truncate">{MATCH[rule.matchType].words(rule.value)}</span>
          </span>
          <ConnectorBadge connector={rule.connector} />
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <Tag tone={urgency.tone}>{urgency.label}</Tag>
        <IconButton label={`Remove ${rule.name}`} icon={<TrashIcon />} onClick={onRemove} />
      </div>
    </li>
  );
}

/** Rules: plain data you write that sorts cards into Now, Soon or FYI, saved to the server the moment you change one. */
export function RulesTab({
  rules,
  loading,
  save,
  reload,
}: {
  rules: readonly InboxRuleEntry[];
  loading: boolean;
  save: (next: readonly InboxRuleEntry[]) => Promise<readonly InboxRuleEntry[]>;
  reload: () => Promise<void>;
}) {
  const [adding, setAdding] = useState(false);
  const active = rules.filter((rule) => rule.enabled).length;

  const persist = (next: readonly InboxRuleEntry[], done: string, undo?: readonly InboxRuleEntry[]) => {
    save(next)
      .then(() => {
        toast(
          done,
          undo
            ? {
                action: {
                  label: "Undo",
                  onAction: () => {
                    persist(undo, "Rule restored");
                  },
                },
              }
            : {},
        );
      })
      .catch(() => {
        toast("Couldn’t save the rules. Nothing changed.");
        void reload();
      });
  };

  return (
    <div className="flex flex-col gap-9">
      <WorkbenchSection
        title="Triage rules"
        description={`${String(rules.length)} ${rules.length === 1 ? "rule" : "rules"} · ${String(active)} on. Each sorts the cards it matches into Now, Soon or FYI, and saves the moment you change it.`}
        actions={
          adding ? null : (
            <Button
              variant="primary"
              size="sm"
              icon={<PlusIcon />}
              onClick={() => {
                setAdding(true);
              }}
            >
              New rule
            </Button>
          )
        }
      >
        {adding ? (
          <NewRule
            onCancel={() => {
              setAdding(false);
            }}
            onAdd={(rule) => {
              setAdding(false);
              persist([...rules, rule], `Saved “${rule.name}”`);
            }}
          />
        ) : null}
        <Card padding="none" clip>
          {loading && rules.length === 0 ? (
            <ul aria-label="Loading rules" className="flex flex-col">
              {[0, 1, 2].map((each) => (
                <li key={each} className="flex min-h-16 items-center gap-4 border-t border-line px-5 first:border-t-0">
                  <span className="h-4 w-7 rounded-full bg-sunken" />
                  <span className="h-3 w-48 rounded-full bg-sunken" />
                </li>
              ))}
            </ul>
          ) : rules.length > 0 ? (
            <ul aria-label="Triage rules" className="flex flex-col">
              {rules.map((rule) => (
                <RuleRow
                  key={rule.id}
                  rule={rule}
                  onToggle={(on) => {
                    persist(
                      rules.map((each) => (each.id === rule.id ? { ...each, enabled: on } : each)),
                      on ? `“${rule.name}” is on` : `“${rule.name}” is off`,
                    );
                  }}
                  onRemove={() => {
                    persist(
                      rules.filter((each) => each.id !== rule.id),
                      `Removed “${rule.name}”`,
                      rules,
                    );
                  }}
                />
              ))}
            </ul>
          ) : (
            <Empty icon={<FunnelSimpleIcon />} title="No rules yet" line="Without rules every card waits as FYI. Start with the senders and words that really need you." />
          )}
        </Card>
      </WorkbenchSection>

      <p className="flex max-w-prose items-start gap-2.5 rounded-lg bg-sunken px-4.5 py-3.5 text-label text-ink-2 shadow-hairline">
        <ShieldCheckIcon size={16} aria-hidden="true" className="mt-px shrink-0 text-ink-3" />
        <span>
          Rules are plain data, never prompts. Cards are scored by deterministic rules on their metadata before any model touches their words, so urgency is never a guess and
          nothing outside can talk its way to Now. Liber can suggest a rule; only you can save one.
        </span>
      </p>
    </div>
  );
}
