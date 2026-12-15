import { ArrowRightIcon, Button, CheckIcon, ChevronDownIcon, ChipButton, Dot, Field, IconButton, LockdownIcon, Segmented, Select, Switch, ToneTag, ZapIcon, cn, toast } from "@liberty/ds";
import type { DotVariant, SelectOption, Tone } from "@liberty/ds";
import { useId, useState } from "react";
import type { MouseEvent, ReactNode } from "react";
import { AnthropicLogo, AntigravityLogo, GeminiLogo, OpenAiLogo } from "../shell/brand-logos";
import {
  AGY_FALLBACK_MODELS,
  agyModelsOf,
  effectiveEffortFor,
  effortOptionsForModel,
  isThoughtLevel,
  testLiberBackend,
} from "../shell/settings-api";
import type { AgyModelOption, AiProviderMode, BackendTestResult, PublicLibertySettings, SettingsUpdatePatch, SystemOneProvider, ThoughtLevel } from "../shell/settings-api";
import { AgyAccountsGroup } from "./agy-accounts";
import { FormField, SaveBar, SettingRow, SettingsGroup, SettingsPage } from "./parts";

type Ai = PublicLibertySettings["ai"];

const MODES: readonly (SelectOption & { readonly value: AiProviderMode; readonly line: string })[] = [
  { value: "auto", label: "Auto", line: "First available provider, with fallback." },
  { value: "agy_acp", label: "Antigravity ACP", line: "Local agy CLI bridge only." },
  { value: "anthropic", label: "Anthropic", line: "Claude API only." },
  { value: "gemini", label: "Google Gemini", line: "Google AI Studio only." },
  { value: "openai_compatible", label: "OpenAI-compatible", line: "OpenAI, OpenRouter, or Ollama only." },
  { value: "local", label: "Offline only", line: "Built-in rules. No external calls." },
];

const CLAUDE_MODELS = ["claude-sonnet-4-20250514", "claude-opus-4-20250514"] as const;
const GEMINI_MODELS = ["gemini-2.5-pro", "gemini-2.5-flash"] as const;
const ENDPOINTS = [
  { label: "Ollama", url: "http://localhost:11434/v1" },
  { label: "OpenRouter", url: "https://openrouter.ai/api/v1" },
  { label: "OpenAI", url: "https://api.openai.com/v1" },
] as const;

const OPENROUTER_MODELS = ["openrouter/free", "google/gemini-2.5-flash", "meta-llama/llama-3.3-70b-instruct:free"] as const;

type ProviderId = "agy" | "anthropic" | "gemini" | "openai" | "openrouter";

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
  readonly openrouterModel: string;
  readonly openrouterKey: string;
  readonly openrouterClear: boolean;
  readonly systemOneProvider: SystemOneProvider;
  readonly jevUrl: string;
  readonly jevModel: string;
  readonly jevTimeoutMs: string;
  readonly jevKey: string;
  readonly jevClear: boolean;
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
    openrouterModel: ai.openrouter?.titleModel || "openrouter/free",
    openrouterKey: "",
    openrouterClear: false,
    systemOneProvider: ai.systemOne?.provider ?? "heuristic",
    jevUrl: ai.systemOne?.jevUrl ?? "",
    jevModel: ai.systemOne?.jevModel ?? "typesafe/jev-nano",
    jevTimeoutMs: String(ai.systemOne?.timeoutMs ?? 2500),
    jevKey: "",
    jevClear: false,
  };
}

/** A key goes out only when you typed one, or as an empty string when you asked to clear it. */
const keyPatch = (typed: string, clear: boolean): { apiKey?: string } => (typed.trim() ? { apiKey: typed.trim() } : clear ? { apiKey: "" } : {});

function patchOf(draft: Draft): SettingsUpdatePatch {
  const timeoutMs = Math.max(250, Math.min(15_000, Math.round(Number(draft.jevTimeoutMs) || 2500)));
  const jevKeyPatch = draft.jevKey.trim()
    ? { jevApiKey: draft.jevKey.trim() }
    : draft.jevClear
      ? { jevApiKey: "" }
      : {};
  return {
    ai: {
      provider: draft.provider,
      // The account in use (its profile folder) changes from the Google accounts list, never from this draft.
      agyAcp: { enabled: draft.agyEnabled, model: draft.agyModel, thoughtLevel: draft.thoughtLevel },
      anthropic: { model: draft.anthropicModel.trim(), ...keyPatch(draft.anthropicKey, draft.anthropicClear) },
      gemini: { model: draft.geminiModel.trim(), ...keyPatch(draft.geminiKey, draft.geminiClear) },
      openaiCompatible: { url: draft.openaiUrl.trim(), model: draft.openaiModel.trim(), ...keyPatch(draft.openaiKey, draft.openaiClear) },
      openrouter: { titleModel: draft.openrouterModel.trim() || "openrouter/free", ...keyPatch(draft.openrouterKey, draft.openrouterClear) },
      systemOne: {
        provider: draft.systemOneProvider,
        jevUrl: draft.jevUrl.trim(),
        jevModel: draft.jevModel.trim() || "typesafe/jev-nano",
        timeoutMs,
        ...jevKeyPatch,
      },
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

/**
 * The live readout: a lamp and its word, the chain Liber answers through in order, the last round trip in
 * milliseconds once a test has timed one, and the test itself. A failed or passed test reads on its own line under it.
 */
function StatusRow({ settings, onResult }: { settings: PublicLibertySettings; onResult?: (result: BackendTestResult) => void }) {
  const chain = settings.environment.activeBackends;
  const thinking = chain.some((name) => name !== LOCAL);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<BackendTestResult | null>(null);
  const lamp: DotVariant = result ? (result.ok ? "live" : "attention") : thinking ? "positive" : "attention";
  const state = result ? (result.ok ? "Connected" : "Unavailable") : thinking ? "Ready" : "Offline only";
  const latency = result && result.latencyMs > 0 ? result.latencyMs.toLocaleString() : null;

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
      <div className="flex items-center gap-5 py-4">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2.5 text-body-sm text-ink">
            <Dot variant={lamp} label={state} />
            {state}
          </p>
          {thinking ? (
            <ol aria-label="Fallback order" className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 ps-4.25 text-label">
              {chain.map((name, index) => (
                <li key={name} className={cn("flex min-w-0 items-center gap-1.5", index === 0 ? "text-ink-2" : "text-ink-3")}>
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
            <p className="mt-1 ps-4.25 text-label text-pretty text-ink-3">No model configured. Enable Antigravity or add an API key below.</p>
          )}
        </div>
        <div className="flex shrink-0 items-center">
          <p aria-live="polite">
            {latency === null ? null : (
              <span className="me-5 flex items-baseline gap-1">
                <span className="text-body-lg tracking-tight text-ink tabular-nums">{latency}</span>
                <span className="text-caption text-ink-3">ms</span>
              </span>
            )}
          </p>
          <Button variant="secondary" size="sm" icon={<ZapIcon />} loading={testing} onClick={test}>
            Test
          </Button>
        </div>
      </div>
      {result ? (
        <p role="status" className="arrive mb-2 flex items-start gap-2.5 rounded-control bg-sunken px-3.5 py-2.5 text-label text-pretty">
          <span className="mt-1.5 shrink-0">
            <Dot variant={result.ok ? "positive" : "attention"} />
          </span>
          <span className="min-w-0">
            <span className={result.ok ? "text-positive-text" : "text-attention-text"}>{backendWords(result.provider)}</span>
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
    <div className={cn("transition-[background-color] duration-hover ease-out", open && "-mx-3.5 rounded-control bg-wash px-3.5")}>
      <div
        onClick={pressRow}
        className={cn(
          "flex min-h-15 cursor-pointer items-center gap-3.5 py-3 transition-[background-color] duration-hover ease-out",
          !open && "-mx-3.5 rounded-control px-3.5 hover-fine:bg-wash",
        )}
      >
        <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-row bg-sunken text-ink-2">
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-body-sm text-ink">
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
        <div id={bodyId} className="arrive flex flex-col gap-5 pt-1 pb-5 ps-11.5 @max-room-narrow/horizon:ps-0">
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

/** A provider's state. A working one wears green with a dot; the rest stay quiet unless they need you. */
const tag = (tone: Tone, words: string) => (
  <ToneTag tone={tone} dot={tone === "emerald"}>
    {words}
  </ToneTag>
);
const keyTag = (hasKey: boolean, clear: boolean) => (hasKey && !clear ? tag("emerald", "Key saved") : tag("neutral", "No key"));

/**
 * Models: the live status and routing in one card, then every provider as a row that opens onto its fields.
 * Edits stay in a draft until saved; a key you type is never shown back, only its last four characters.
 */
export function AiBrainTab({ settings, saving, update }: { settings: PublicLibertySettings; saving: boolean; update: (patch: SettingsUpdatePatch) => Promise<PublicLibertySettings> }) {
  const base = draftOf(settings.ai);
  const [draft, setDraft] = useState<Draft>(base);
  const [seen, setSeen] = useState<Draft>(base);
  const [open, setOpen] = useState<ProviderId | null>(null);
  const [tested, setTested] = useState<readonly AgyModelOption[] | null>(null);
  const agyModels = tested ?? agyModelsOf(settings);
  const agyEffortOptions = effortOptionsForModel(agyModels, draft.agyModel);
  const effectiveAgyEffort = effectiveEffortFor(agyModels, draft.agyModel, draft.thoughtLevel);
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
  const inUse = env.agyAccounts?.find((account) => account.geminiDir === profile)?.email ?? profile;
  const inChain = [chainHas(/^agy acp/), chainHas(/^anthropic ·/), chainHas(/^gemini ·/), savedHost !== null && env.activeBackends.some((name) => name.endsWith(`(${savedHost})`))];

  const agyTag = !draft.agyEnabled ? tag("neutral", "Off") : !env.agyInstalled ? tag("amber", "Not found") : env.agyAuthReady ? tag("emerald", "Ready") : tag("amber", "Sign in");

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
    <SettingsPage title="Models" line="Providers, fallback order, and API keys.">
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
        title="Fast reflex router"
        aside={draft.systemOneProvider === "jev" ? "Jev" : draft.systemOneProvider === "fast_llm" ? "Fast model" : "Built-in"}
      >
        <SettingRow
          title="Reflex mode"
          description="Quickly routes simple checks and background triage before calling your main model."
          control={
            <Segmented
              label="Fast reflex router"
              value={draft.systemOneProvider}
              options={[
                { value: "heuristic", label: "Built-in" },
                { value: "fast_llm", label: "Fast model" },
                { value: "jev", label: "Jev endpoint" },
              ]}
              onValueChange={(value) => {
                if (value === "heuristic" || value === "fast_llm" || value === "jev") set("systemOneProvider", value);
              }}
            />
          }
        >
          {draft.systemOneProvider === "jev" ? (
            <div className="flex flex-col gap-3.5 rounded-row bg-sunken p-3.5">
              <FormField label="Base URL" hint="OpenAI-compatible Jev server base URL.">
                {({ id, describedBy }) => (
                  <Field
                    id={id}
                    label="Jev Base URL"
                    type="url"
                    spellCheck={false}
                    placeholder="http://127.0.0.1:8088"
                    value={draft.jevUrl}
                    onChange={(event) => set("jevUrl", event.target.value)}
                    {...(describedBy ? { "aria-describedby": describedBy } : {})}
                  />
                )}
              </FormField>
              <FormField label="Model">
                {({ id }) => (
                  <Field
                    id={id}
                    label="Jev Model"
                    spellCheck={false}
                    placeholder="typesafe/jev-nano"
                    value={draft.jevModel}
                    onChange={(event) => set("jevModel", event.target.value)}
                  />
                )}
              </FormField>
              <FormField label="Timeout (ms)" hint="250–15000ms before falling back to Built-in.">
                {({ id, describedBy }) => (
                  <Field
                    id={id}
                    label="Jev Timeout (ms)"
                    type="number"
                    inputMode="numeric"
                    min={250}
                    max={15000}
                    value={draft.jevTimeoutMs}
                    onChange={(event) => set("jevTimeoutMs", event.target.value)}
                    {...(describedBy ? { "aria-describedby": describedBy } : {})}
                  />
                )}
              </FormField>
              <KeyField
                hasKey={ai.systemOne?.hasApiKey ?? false}
                preview={ai.systemOne?.apiKeyPreview ?? ""}
                typed={draft.jevKey}
                clear={draft.jevClear}
                onTyped={(value) => set("jevKey", value)}
                onClear={(clear) => set("jevClear", clear)}
              />
            </div>
          ) : null}
        </SettingRow>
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
          icon={<AntigravityLogo size={18} />}
          name="Antigravity ACP"
          summary={draft.agyEnabled ? `${agyModels.find((each) => each.id === draft.agyModel)?.name ?? draft.agyModel} · ${inUse}` : "agy bridge · off"}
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
          <FormField label="Model" hint="Models reported by agy on this machine.">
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
                  setDraft((last) => ({
                    ...last,
                    agyModel: value,
                    thoughtLevel: effectiveEffortFor(agyModels, value, last.thoughtLevel),
                  }));
                }}
                {...(describedBy ? { "aria-describedby": describedBy } : {})}
              />
            )}
          </FormField>
          {agyEffortOptions.length > 0 ? (
            <FormField label="Reasoning effort" hint="Higher effort takes longer and thinks deeper.">
              {({ describedBy }) => (
                <div {...(describedBy ? { "aria-describedby": describedBy } : {})}>
                  <Segmented
                    label="Reasoning effort"
                    value={effectiveAgyEffort}
                    options={agyEffortOptions.map((each) => ({ value: each.id, label: each.label }))}
                    onValueChange={(value) => {
                      if (isThoughtLevel(value)) set("thoughtLevel", value);
                    }}
                  />
                </div>
              )}
            </FormField>
          ) : (
            <FormField label="Reasoning effort" hint="This model uses a fixed reasoning profile.">
              {() => <p className="text-label text-ink-3">Fixed by model</p>}
            </FormField>
          )}
          {!env.agyInstalled ? (
            <p className="text-label text-pretty text-ink-2">agy isn’t installed on the server. Install Antigravity, then test again.</p>
          ) : !env.agyAuthReady ? (
            <p className="text-label text-pretty text-ink-2">Not signed in. Add a Google account below.</p>
          ) : env.agyBin ? (
            <p className="truncate text-caption text-ink-3" title={env.agyBin}>
              {env.agyBin}
            </p>
          ) : null}
        </ProviderRow>

        <ProviderRow
          icon={<AnthropicLogo size={16} />}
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
          icon={<GeminiLogo size={18} />}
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
          icon={<OpenAiLogo size={18} />}
          name="OpenAI-compatible"
          summary={endpointHost ? `${endpointHost}${draft.openaiModel.trim() ? ` · ${draft.openaiModel.trim()}` : ""}` : "OpenAI, OpenRouter, or Ollama"}
          status={draft.openaiUrl.trim() ? tag("neutral", "Set") : tag("neutral", "Not set")}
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

        <ProviderRow
          icon={<ZapIcon size={18} />}
          name="OpenRouter"
          summary={`Chat auto-naming · ${draft.openrouterModel.trim() || "openrouter/free"}`}
          status={keyTag(ai.openrouter?.hasApiKey ?? false, draft.openrouterClear)}
          live={false}
          open={open === "openrouter"}
          onToggle={toggle("openrouter")}
        >
          <p className="text-label text-pretty text-ink-2">Names new chats in the background. Falls back automatically to your active fast model when no key is set.</p>
          <FormField label="Title model">
            {({ id }) => (
              <div className="flex flex-col gap-2">
                <Field
                  id={id}
                  label="Title model"
                  spellCheck={false}
                  placeholder="openrouter/free"
                  value={draft.openrouterModel}
                  onChange={(event) => {
                    set("openrouterModel", event.target.value);
                  }}
                />
                <QuickChips
                  label="Common title models"
                  choices={OPENROUTER_MODELS.map((model) => ({ label: model, value: model }))}
                  value={draft.openrouterModel}
                  onChoose={(value) => {
                    set("openrouterModel", value);
                  }}
                />
              </div>
            )}
          </FormField>
          <KeyField
            hasKey={ai.openrouter?.hasApiKey ?? false}
            preview={ai.openrouter?.apiKeyPreview ?? ""}
            typed={draft.openrouterKey}
            clear={draft.openrouterClear}
            onTyped={(value) => {
              set("openrouterKey", value);
            }}
            onClear={(clear) => {
              set("openrouterClear", clear);
            }}
          />
        </ProviderRow>
      </SettingsGroup>

      {ai.agyAcp.enabled && env.agyInstalled ? <AgyAccountsGroup settings={settings} update={update} /> : null}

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
