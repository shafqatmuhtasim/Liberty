import { ArrowRightIcon, Button, CheckIcon, ChevronDownIcon, ChipButton, CopyIcon, Dot, Field, IconButton, LockdownIcon, PlugIcon, RocketIcon, Segmented, Select, Switch, Tooltip, ZapIcon, cn, toast } from "@liberty/ds";
import type { DotVariant, SelectOption } from "@liberty/ds";
import { GoogleLogoIcon } from "@phosphor-icons/react";
import { useEffect, useId, useState } from "react";
import type { MouseEvent, ReactNode } from "react";
import { Tag } from "../shell/parts";
import type { TagTone } from "../shell/parts";
import { AGY_FALLBACK_MODELS, THOUGHT_LEVELS, agyModelsOf, isThoughtLevel, testLiberBackend } from "../shell/settings-api";
import type { AiProviderMode, BackendTestResult, PublicLibertySettings, SettingsUpdatePatch, ThoughtLevel } from "../shell/settings-api";
import { FormField, SaveBar, SettingRow, SettingsGroup, SettingsPage } from "./parts";

type Ai = PublicLibertySettings["ai"];

const MODES: readonly (SelectOption & { readonly value: AiProviderMode; readonly line: string })[] = [
  { value: "auto", label: "Auto", line: "First available provider, with fallback." },
  { value: "agy_acp", label: "Antigravity ACP", line: "Local agy CLI bridge only." },
  { value: "anthropic", label: "Anthropic", line: "Claude API only." },
  { value: "gemini", label: "Google Gemini", line: "Google AI Studio only." },
  { value: "openai_compatible", label: "OpenAI-compatible", line: "OpenAI, OpenRouter or local Ollama only." },
  { value: "local", label: "Offline only", line: "Built-in rules. No external calls." },
];

const CLAUDE_MODELS = ["claude-sonnet-4-20250514", "claude-opus-4-20250514"] as const;
const GEMINI_MODELS = ["gemini-2.5-pro", "gemini-2.5-flash"] as const;
const ENDPOINTS = [
  { label: "Ollama", url: "http://localhost:11434/v1" },
  { label: "OpenRouter", url: "https://openrouter.ai/api/v1" },
  { label: "OpenAI", url: "https://api.openai.com/v1" },
] as const;

type ProviderId = "agy" | "anthropic" | "gemini" | "openai";

/** What you are editing. A key field holds only a new key you typed; empty leaves the saved one alone. */
interface Draft {
  readonly provider: AiProviderMode;
  readonly agyEnabled: boolean;
  readonly geminiDir: string;
  readonly agyModel: string;
  readonly thoughtLevel: ThoughtLevel;
  readonly anthropicModel: string;
  readonly anthropicKey: string;
  readonly anthropicClear: boolean;
  readonly geminiModel: string;
  readonly geminiKey: string;
  readonly geminiClear: boolean;
  readonly openaiUrl: string;
  readonly openaiModel: string;
  readonly openaiKey: string;
  readonly openaiClear: boolean;
}

function draftOf(ai: Ai): Draft {
  return {
    provider: ai.provider,
    agyEnabled: ai.agyAcp.enabled,
    geminiDir: ai.agyAcp.geminiDir,
    agyModel: ai.agyAcp.model || (AGY_FALLBACK_MODELS[0]?.id ?? ""),
    thoughtLevel: ai.agyAcp.thoughtLevel,
    anthropicModel: ai.anthropic.model,
    anthropicKey: "",
    anthropicClear: false,
    geminiModel: ai.gemini.model,
    geminiKey: "",
    geminiClear: false,
    openaiUrl: ai.openaiCompatible.url,
    openaiModel: ai.openaiCompatible.model,
    openaiKey: "",
    openaiClear: false,
  };
}

/** A key goes out only when you typed one, or as an empty string when you asked to clear it. */
const keyPatch = (typed: string, clear: boolean): { apiKey?: string } => (typed.trim() ? { apiKey: typed.trim() } : clear ? { apiKey: "" } : {});

function patchOf(draft: Draft): SettingsUpdatePatch {
  return {
    ai: {
      provider: draft.provider,
      agyAcp: { enabled: draft.agyEnabled, geminiDir: draft.geminiDir.trim() || ".liberty-acp", model: draft.agyModel, thoughtLevel: draft.thoughtLevel },
      anthropic: { model: draft.anthropicModel.trim(), ...keyPatch(draft.anthropicKey, draft.anthropicClear) },
      gemini: { model: draft.geminiModel.trim(), ...keyPatch(draft.geminiKey, draft.geminiClear) },
      openaiCompatible: { url: draft.openaiUrl.trim(), model: draft.openaiModel.trim(), ...keyPatch(draft.openaiKey, draft.openaiClear) },
    },
  };
}

const sameDraft = (a: Draft, b: Draft) => (Object.keys(a) as (keyof Draft)[]).every((key) => a[key] === b[key]);

/** The chain as the server resolved it: "agy acp (.liberty-acp)" stays whole, ids read as words. */
const backendWords = (name: string) => name.replace(/[-_]/g, " ");

/** The offline fallback the server always keeps at the end of the chain. */
const LOCAL = "local companion";

/** The host an OpenAI-compatible endpoint is named by in the chain, such as "localhost:11434". */
function hostOf(url: string): string | null {
  try {
    return new URL(url.trim()).host;
  } catch {
    return null;
  }
}

function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => {
      setCopied(false);
    }, 1600);
    return () => {
      window.clearTimeout(timer);
    };
  }, [copied]);
  return (
    <div className="flex items-center gap-2 rounded-sm material-well py-1 ps-3 pe-1">
      <span translate="no" className="min-w-0 flex-1 truncate text-label font-medium text-ink tabular-nums select-all">
        {command}
      </span>
      <Tooltip label={copied ? "Copied" : "Copy command"}>
        <IconButton
          label="Copy command"
          icon={copied ? <CheckIcon /> : <CopyIcon />}
          className="size-7.5"
          onClick={() => {
            void navigator.clipboard
              .writeText(command)
              .then(() => {
                setCopied(true);
              })
              .catch(() => {
                toast("Copy failed. Select it and copy by hand.");
              });
          }}
        />
      </Tooltip>
    </div>
  );
}

/**
 * The live readout: a lamp and its word, the chain Liber answers through in order, the last round trip in
 * milliseconds and the test that times one. A failed or passed test reads on its own line under it.
 */
function StatusRow({ settings, onResult }: { settings: PublicLibertySettings; onResult?: (result: BackendTestResult) => void }) {
  const chain = settings.environment.activeBackends;
  const thinking = chain.some((name) => name !== LOCAL);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<BackendTestResult | null>(null);
  const lamp: DotVariant = result ? (result.ok ? "live" : "attention") : thinking ? "positive" : "attention";
  const state = result ? (result.ok ? "Connected" : "Unavailable") : thinking ? "Ready" : "Offline only";
  const latency = result && result.latencyMs > 0 ? result.latencyMs.toLocaleString() : "—";

  const test = () => {
    setTesting(true);
    testLiberBackend()
      .then((next) => {
        setResult(next);
        onResult?.(next);
      })
      .catch((error: unknown) => {
        setResult({ ok: false, provider: chain[0] ?? "none", latencyMs: 0, message: error instanceof Error ? error.message : "No response from server." });
      })
      .finally(() => {
        setTesting(false);
      });
  };

  return (
    <>
      <div className="flex items-center gap-5 px-5 py-4">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2.5 text-body-sm font-medium text-ink">
            <Dot variant={lamp} label={state} />
            {state}
          </p>
          {thinking ? (
            <ol aria-label="Fallback order" className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 ps-4.25 text-label">
              {chain.map((name, index) => (
                <li key={name} className={cn("flex min-w-0 items-center gap-1.5", index === 0 ? "font-medium text-ink-2" : "text-ink-3")}>
                  {index > 0 ? (
                    <span aria-hidden="true" className="inline-grid shrink-0 text-ink-4">
                      <ArrowRightIcon size={13} />
                    </span>
                  ) : null}
                  <span className="truncate">{backendWords(name)}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-1 ps-4.25 text-label text-pretty text-ink-3">No model set up. Turn on Antigravity or add a key below.</p>
          )}
        </div>
        <p aria-live="polite" className="flex shrink-0 items-baseline gap-1">
          <span className="text-body-lg font-medium tracking-tight text-ink tabular-nums">{latency}</span>
          <span className="text-caption text-ink-3">ms</span>
        </p>
        <Button variant="secondary" size="sm" icon={<ZapIcon />} loading={testing} onClick={test}>
          Test
        </Button>
      </div>
      {result ? (
        <p role="status" className="arrive flex items-start gap-2.5 bg-wash px-5 py-2.75 text-label text-pretty">
          <span className="mt-1.5 shrink-0">
            <Dot variant={result.ok ? "positive" : "attention"} />
          </span>
          <span className="min-w-0">
            <span className={cn("font-medium", result.ok ? "text-positive-text" : "text-attention-text")}>{backendWords(result.provider)}</span>
            <span className="text-ink-2"> · {result.message}</span>
          </span>
        </p>
      ) : null}
    </>
  );
}

/** Presses on these inside a provider's head work on their own and leave the row as it is. */
const OWN_CONTROLS = "button, input, label, a, [role='switch']";

/**
 * One provider as a single calm row: its mark, its name with a lamp while it sits in the live chain, a summary
 * of what is set, and its state. Pressing the row, or its caret, opens its fields under it; one is open at a time.
 */
function ProviderRow({
  icon,
  name,
  summary,
  status,
  live,
  control,
  open,
  onToggle,
  children,
}: {
  icon: ReactNode;
  name: string;
  summary: string;
  status: ReactNode;
  /** In the live chain right now. */
  live: boolean;
  /** A control in the head, such as the on switch. */
  control?: ReactNode;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const bodyId = useId();
  const pressRow = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target instanceof Element && event.target.closest(OWN_CONTROLS)) return;
    onToggle();
  };
  return (
    <div className={cn("transition-[background-color] duration-hover ease-out", open && "bg-wash")}>
      <div
        onClick={pressRow}
        className="flex min-h-16 cursor-pointer items-center gap-3.5 px-5 py-3 transition-[background-color] duration-hover ease-out hover-fine:bg-wash"
      >
        <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-xs bg-raised text-ink-2 shadow-hairline">
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-body-sm font-medium text-ink">
            {name}
            {live ? <Dot variant="positive" label="In the chain" /> : null}
          </p>
          <p className="truncate text-caption text-ink-3 tabular-nums">{summary}</p>
        </div>
        <span className="@max-room-narrow/horizon:hidden">{status}</span>
        {control}
        <IconButton
          label={open ? `Close ${name}` : `Set up ${name}`}
          aria-expanded={open}
          aria-controls={bodyId}
          icon={
            <span className={cn("inline-grid transition-[rotate] duration-hover ease-out", open && "rotate-180")}>
              <ChevronDownIcon />
            </span>
          }
          onClick={onToggle}
        />
      </div>
      {open ? (
        <div id={bodyId} className="arrive flex flex-col gap-5 pt-1 pe-5 pb-5.5 ps-16.5 @max-room-narrow/horizon:ps-5">
          {children}
        </div>
      ) : null}
    </div>
  );
}

function KeyField({
  hasKey,
  preview,
  typed,
  clear,
  onTyped,
  onClear,
}: {
  hasKey: boolean;
  preview: string;
  typed: string;
  clear: boolean;
  onTyped: (value: string) => void;
  onClear: (clear: boolean) => void;
}) {
  const saved = hasKey && !clear;
  return (
    <FormField
      label="API key"
      aside={saved ? <span className="tabular-nums">Saved {preview}</span> : clear ? "Clears on save" : "Not set"}
      hint={saved ? "Leave blank to keep the saved key." : "Stored on your server only."}
    >
      {({ id, describedBy }) => (
        <div className="flex items-center gap-2">
          <Field
            id={id}
            label="API key"
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder={saved ? preview : "Paste a key"}
            value={typed}
            onChange={(event) => {
              onTyped(event.target.value);
            }}
            {...(describedBy ? { "aria-describedby": describedBy } : {})}
            className="flex-1"
          />
          {hasKey ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                onClear(!clear);
              }}
            >
              {clear ? "Keep" : "Clear"}
            </Button>
          ) : null}
        </div>
      )}
    </FormField>
  );
}

/** A model name to type, with a few known ones a press away. */
function ModelField({ value, onChange, models, placeholder }: { value: string; onChange: (value: string) => void; models: readonly string[]; placeholder: string }) {
  return (
    <FormField label="Model">
      {({ id }) => (
        <div className="flex flex-col gap-2">
          <Field
            id={id}
            label="Model"
            spellCheck={false}
            placeholder={placeholder}
            value={value}
            onChange={(event) => {
              onChange(event.target.value);
            }}
          />
          {models.length > 0 ? <QuickChips label="Known models" choices={models.map((model) => ({ label: model, value: model }))} value={value} onChoose={onChange} /> : null}
        </div>
      )}
    </FormField>
  );
}

function QuickChips({ label, choices, value, onChoose }: { label: string; choices: readonly { readonly label: string; readonly value: string }[]; value: string; onChoose: (value: string) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {choices.map((choice) => {
        const on = value === choice.value;
        return (
          <ChipButton
            key={choice.value}
            aria-pressed={on}
            onClick={() => {
              onChoose(choice.value);
            }}
            className="gap-1.5"
          >
            {on ? <CheckIcon size={14} /> : null}
            <span className="tabular-nums">{choice.label}</span>
          </ChipButton>
        );
      })}
    </div>
  );
}

const tag = (tone: TagTone, words: string) => <Tag tone={tone}>{words}</Tag>;
const keyTag = (hasKey: boolean, clear: boolean) => (hasKey && !clear ? tag("accent", "Key saved") : tag("plain", "No key"));

/**
 * Models: the live status and routing in one card, then every provider as a row that opens onto its fields.
 * Edits stay in a draft until saved; a key you type is never shown back, only its last four characters.
 */
export function AiBrainTab({ settings, saving, update }: { settings: PublicLibertySettings; saving: boolean; update: (patch: SettingsUpdatePatch) => Promise<PublicLibertySettings> }) {
  const base = draftOf(settings.ai);
  const [draft, setDraft] = useState<Draft>(base);
  const [seen, setSeen] = useState<Draft>(base);
  const [open, setOpen] = useState<ProviderId | null>(null);
  const [tested, setTested] = useState<readonly { readonly id: string; readonly name: string }[] | null>(null);
  const agyModels = tested ?? agyModelsOf(settings);
  // A change made elsewhere (the model picker in Liber's chat) lands here too, unless you are mid-edit.
  if (!sameDraft(seen, base)) {
    setSeen(base);
    if (sameDraft(draft, seen)) setDraft(base);
  }
  const env = settings.environment;
  const ai = settings.ai;
  const dirty = !sameDraft(draft, base);
  const mode = MODES.find((each) => each.value === draft.provider) ?? MODES[0];
  const chainHas = (needle: RegExp) => env.activeBackends.some((name) => needle.test(name.toLowerCase()));
  const endpointHost = hostOf(draft.openaiUrl);
  const savedHost = hostOf(ai.openaiCompatible.url);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((last) => ({ ...last, [key]: value }));
  };
  const toggle = (id: ProviderId) => () => {
    setOpen((last) => (last === id ? null : id));
  };
  const profile = draft.geminiDir.trim() || ".liberty-acp";
  const loginCommand = `agy acp --gemini-dir ${profile} --login`;
  const inChain = [chainHas(/^agy acp/), chainHas(/^anthropic ·/), chainHas(/^gemini ·/), savedHost !== null && env.activeBackends.some((name) => name.endsWith(`(${savedHost})`))];

  const agyTag = !draft.agyEnabled ? tag("plain", "Off") : !env.agyInstalled ? tag("attention", "Not found") : env.agyAuthReady ? tag("accent", "Ready") : tag("attention", "Sign in");

  const save = () => {
    update(patchOf(draft))
      .then((next) => {
        setDraft(draftOf(next.ai));
        toast("Saved.");
      })
      .catch(() => {
        toast("Save failed. Try again.");
      });
  };

  return (
    <SettingsPage title="Models" line="Where Liber thinks, in what order, and with which keys.">
      <SettingsGroup title="Status">
        <StatusRow
          settings={settings}
          onResult={(result) => {
            if (result.availableModels && result.availableModels.length > 0) setTested(result.availableModels);
          }}
        />
        <SettingRow
          title="Routing"
          description={mode?.line}
          control={
            <Select
              label="Routing mode"
              size="sm"
              value={draft.provider}
              options={MODES}
              onValueChange={(value) => {
                const next = MODES.find((each) => each.value === value);
                if (next) set("provider", next.value);
              }}
              className="w-52 @max-room-narrow/horizon:w-full"
            />
          }
        />
      </SettingsGroup>

      <SettingsGroup
        title="Providers"
        aside={`${String(inChain.filter(Boolean).length)} in chain`}
        note={
          <>
            <span className="inline-grid shrink-0">
              <LockdownIcon size={14} />
            </span>
            Keys stay on your server and are masked here.
          </>
        }
      >
        <ProviderRow
          icon={<RocketIcon size={16} />}
          name="Antigravity ACP"
          summary={draft.agyEnabled ? `${agyModels.find((each) => each.id === draft.agyModel)?.name ?? draft.agyModel} · ${profile}` : "Local agy bridge · off"}
          status={agyTag}
          live={inChain[0] === true}
          open={open === "agy"}
          onToggle={toggle("agy")}
          control={
            <Switch
              size="sm"
              label="Use Antigravity ACP"
              checked={draft.agyEnabled}
              onCheckedChange={(on) => {
                set("agyEnabled", on);
              }}
            />
          }
        >
          <FormField label="Model" hint="The models agy reports on this machine.">
            {({ id, describedBy }) => (
              <Select
                id={id}
                label="agy model"
                value={draft.agyModel}
                options={[
                  ...agyModels.map((each) => ({ value: each.id, label: each.name })),
                  ...(agyModels.some((each) => each.id === draft.agyModel) || !draft.agyModel ? [] : [{ value: draft.agyModel, label: draft.agyModel }]),
                ]}
                onValueChange={(value) => {
                  set("agyModel", value);
                }}
                {...(describedBy ? { "aria-describedby": describedBy } : {})}
              />
            )}
          </FormField>
          <FormField label="Reasoning effort" hint="Higher thinks longer before answering, and costs more time.">
            {({ describedBy }) => (
              <div {...(describedBy ? { "aria-describedby": describedBy } : {})}>
                <Segmented
                  label="Reasoning effort"
                  value={draft.thoughtLevel}
                  options={THOUGHT_LEVELS}
                  onValueChange={(value) => {
                    if (isThoughtLevel(value)) set("thoughtLevel", value);
                  }}
                />
              </div>
            )}
          </FormField>
          <FormField label="Profile folder" hint="A folder inside your home directory.">
            {({ id, describedBy }) => (
              <Field
                id={id}
                label="Profile folder"
                spellCheck={false}
                placeholder=".liberty-acp"
                value={draft.geminiDir}
                onChange={(event) => {
                  set("geminiDir", event.target.value);
                }}
                {...(describedBy ? { "aria-describedby": describedBy } : {})}
              />
            )}
          </FormField>
          {!env.agyInstalled ? (
            <p className="text-label text-pretty text-ink-2">agy isn't on this machine. Install Antigravity, then test again.</p>
          ) : !env.agyAuthReady ? (
            <div className="flex flex-col gap-2">
              <p className="text-label text-ink-2">Sign in once from a terminal:</p>
              <CopyCommand command={loginCommand} />
            </div>
          ) : env.agyBin ? (
            <p className="truncate text-caption text-ink-3" title={env.agyBin}>
              {env.agyBin}
            </p>
          ) : null}
        </ProviderRow>

        <ProviderRow
          icon={<span className="text-label leading-none font-strong">A</span>}
          name="Anthropic"
          summary={draft.anthropicModel.trim() || "No model"}
          status={keyTag(ai.anthropic.hasApiKey, draft.anthropicClear)}
          live={inChain[1] === true}
          open={open === "anthropic"}
          onToggle={toggle("anthropic")}
        >
          <ModelField
            placeholder="claude-sonnet-4-20250514"
            value={draft.anthropicModel}
            models={CLAUDE_MODELS}
            onChange={(value) => {
              set("anthropicModel", value);
            }}
          />
          <KeyField
            hasKey={ai.anthropic.hasApiKey}
            preview={ai.anthropic.apiKeyPreview}
            typed={draft.anthropicKey}
            clear={draft.anthropicClear}
            onTyped={(value) => {
              set("anthropicKey", value);
            }}
            onClear={(clear) => {
              set("anthropicClear", clear);
            }}
          />
        </ProviderRow>

        <ProviderRow
          icon={<GoogleLogoIcon size={16} />}
          name="Google Gemini"
          summary={draft.geminiModel.trim() || "No model"}
          status={keyTag(ai.gemini.hasApiKey, draft.geminiClear)}
          live={inChain[2] === true}
          open={open === "gemini"}
          onToggle={toggle("gemini")}
        >
          <ModelField
            placeholder="gemini-2.5-pro"
            value={draft.geminiModel}
            models={GEMINI_MODELS}
            onChange={(value) => {
              set("geminiModel", value);
            }}
          />
          <KeyField
            hasKey={ai.gemini.hasApiKey}
            preview={ai.gemini.apiKeyPreview}
            typed={draft.geminiKey}
            clear={draft.geminiClear}
            onTyped={(value) => {
              set("geminiKey", value);
            }}
            onClear={(clear) => {
              set("geminiClear", clear);
            }}
          />
        </ProviderRow>

        <ProviderRow
          icon={<PlugIcon size={16} />}
          name="OpenAI-compatible"
          summary={endpointHost ? `${endpointHost}${draft.openaiModel.trim() ? ` · ${draft.openaiModel.trim()}` : ""}` : "OpenAI, OpenRouter or Ollama"}
          status={draft.openaiUrl.trim() ? tag("plain", "Set") : tag("plain", "Not set")}
          live={inChain[3] === true}
          open={open === "openai"}
          onToggle={toggle("openai")}
        >
          <FormField label="Base URL">
            {({ id }) => (
              <div className="flex flex-col gap-2">
                <Field
                  id={id}
                  label="Base URL"
                  type="url"
                  spellCheck={false}
                  placeholder="http://localhost:11434/v1"
                  value={draft.openaiUrl}
                  onChange={(event) => {
                    set("openaiUrl", event.target.value);
                  }}
                />
                <QuickChips
                  label="Known endpoints"
                  choices={ENDPOINTS.map((endpoint) => ({ label: endpoint.label, value: endpoint.url }))}
                  value={draft.openaiUrl}
                  onChoose={(value) => {
                    set("openaiUrl", value);
                  }}
                />
              </div>
            )}
          </FormField>
          <ModelField
            placeholder="llama3.1, gpt-4.1, anthropic/claude-sonnet-4"
            value={draft.openaiModel}
            models={[]}
            onChange={(value) => {
              set("openaiModel", value);
            }}
          />
          <KeyField
            hasKey={ai.openaiCompatible.hasApiKey}
            preview={ai.openaiCompatible.apiKeyPreview}
            typed={draft.openaiKey}
            clear={draft.openaiClear}
            onTyped={(value) => {
              set("openaiKey", value);
            }}
            onClear={(clear) => {
              set("openaiClear", clear);
            }}
          />
        </ProviderRow>
      </SettingsGroup>

      <SaveBar
        open={dirty}
        note="Unsaved changes"
        saveLabel="Save"
        saving={saving}
        onSave={save}
        onDiscard={() => {
          setDraft(base);
        }}
      />
    </SettingsPage>
  );
}
