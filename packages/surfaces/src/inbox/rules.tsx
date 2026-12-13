import { Button, Field, FilterIcon, IconButton, PlugIcon, PlusIcon, Select, ShieldIcon, Switch, ToneTag, TrashIcon, cn, toast } from "@liberty/ds";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { Empty } from "../shell/parts";
import type { InboxRuleEntry, InboxRulesSaved } from "../shell/settings-api";
import { SOURCE_META, URGENCIES, URGENCY, sourceLook } from "../shell/signals";
import { refreshSystemStatus } from "../shell/system";
import { WorkbenchSection } from "../shell/workbench";
import { URGENCY_TONE } from "./urgency";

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
  awaiting_me: { label: "Awaiting me", placeholder: "reply needed", words: () => "Awaiting reply" },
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
  if (connector === "all") return <ToneTag>All connectors</ToneTag>;
  const look = sourceLook(connector);
  const Icon = look.icon;
  return <ToneTag icon={<Icon />}>{look.name}</ToneTag>;
}

function Labelled({ id, label, children, className }: { id: string; label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-caption text-ink-3">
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
    <div className="arrive rounded-pane bg-sunken">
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
        <div className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3">
          <p className="min-w-0 flex-1 text-label text-ink-3">
            {name.trim() ? (
              <>
                <span className="text-ink-2">{name.trim()}</span> · {MATCH[matchType].words(value)} · {URGENCY[urgency].label}
              </>
            ) : (
              "Enter a name and match condition."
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
    </div>
  );
}

/** One rule as a clean hairline-divided row directly on canvas: connector mark, name, match condition, urgency tag, and toggle. */
function RuleRow({ rule, onToggle, onRemove }: { rule: InboxRuleEntry; onToggle: (on: boolean) => void; onRemove: () => void }) {
  const urgency = URGENCY[rule.urgency];
  const Icon = rule.connector === "all" ? PlugIcon : sourceLook(rule.connector).icon;
  return (
    <li className="arrive flex min-h-15 items-center gap-3.5 border-t border-line py-3 transition-[background-color] duration-hover ease-out first:border-t-0 hover-fine:bg-wash max-sheet:gap-3">
      <span aria-hidden="true" className="inline-grid size-7 shrink-0 place-items-center rounded-control bg-sunken text-ink-2">
        <Icon size={15} />
      </span>
      <div className="min-w-0 flex-1">
        <p className={cn("truncate text-nav", rule.enabled ? "text-ink" : "text-ink-3")}>{rule.name}</p>
        <p className="mt-1 flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="inline-block max-w-60 truncate rounded-tag bg-sunken px-2 py-0.5 text-caption text-ink-2">{MATCH[rule.matchType].words(rule.value)}</span>
          <ConnectorBadge connector={rule.connector} />
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <ToneTag tone={URGENCY_TONE[rule.urgency]}>{urgency.label}</ToneTag>
        <Switch label={`${rule.name} is on`} size="sm" checked={rule.enabled} onCheckedChange={onToggle} />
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
  save: (next: readonly InboxRuleEntry[]) => Promise<InboxRulesSaved>;
  reload: () => Promise<void>;
}) {
  const [adding, setAdding] = useState(false);
  const active = rules.filter((rule) => rule.enabled).length;

  const persist = (next: readonly InboxRuleEntry[], done: string, undo?: readonly InboxRuleEntry[]) => {
    save(next)
      .then(({ rescored }) => {
        const updated = rescored?.updated ?? 0;
        if (updated > 0) void refreshSystemStatus();
        toast(
          updated > 0 ? `${done} · rescored ${String(updated)} ${updated === 1 ? "card" : "cards"}` : done,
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
        toast("Couldn’t save rules.");
        void reload();
      });
  };

  return (
    <div className="flex flex-col gap-9">
      <WorkbenchSection
        title="Triage rules"
        description={`${String(active)} of ${String(rules.length)} active.`}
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
        <div className="border-t border-line">
          {loading && rules.length === 0 ? (
            <ul aria-label="Loading rules" className="flex flex-col">
              {[0, 1, 2].map((each) => (
                <li key={each} className="flex min-h-15 items-center gap-4 border-t border-line first:border-t-0">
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
            <Empty icon={<FilterIcon />} title="No rules" line="Add a rule to sort incoming signals automatically." />
          )}
        </div>
      </WorkbenchSection>

      <p className="-mt-4 flex items-start gap-1.5 px-1 text-caption text-ink-3">
        <span className="inline-grid shrink-0">
          <ShieldIcon size={14} />
        </span>
        Rules sort cards using metadata only.
      </p>
    </div>
  );
}
