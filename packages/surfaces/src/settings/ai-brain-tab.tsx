import { Button, Card, ChipButton, Dot, Field, IconButton, Monogram, Select, Switch, Tooltip, cn, toast } from "@liberty/ds";
import type { DotVariant, SelectOption } from "@liberty/ds";
import {
  ArrowRightIcon,
  BrainIcon,
  CheckIcon,
  CopyIcon,
  CubeIcon,
  GoogleLogoIcon,
  LightningIcon,
  PlugsConnectedIcon,
  RocketLaunchIcon,
  SparkleIcon,
} from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Tag } from "../shell/parts";
import type { TagTone } from "../shell/parts";
import { testLiberBackend } from "../shell/settings-api";
import type { AiProviderMode, BackendTestResult, PublicLibertySettings, SettingsUpdatePatch } from "../shell/settings-api";
import { WorkbenchSection } from "../shell/workbench";
import { FormField, SaveBar, SettingRow, SettingsCard } from "./parts";

type Ai = PublicLibertySettings["ai"];

const MODES: readonly (SelectOption & { readonly value: AiProviderMode; readonly line: string })[] = [
  { value: "auto", label: "Auto (Best Available)", line: "Tries every provider you have set up, best first, and falls back the moment one fails." },
  { value: "agy_acp", label: "Antigravity ACP", line: "Only the local agy acp bridge, on its own signed-in profile." },
  { value: "anthropic", label: "Anthropic Claude", line: "Only Claude, with your Anthropic key." },
  { value: "gemini", label: "Google Gemini", line: "Only Gemini, with your Google AI key." },
  { value: "openai_compatible", label: "OpenAI-Compatible", line: "Only the endpoint you name: OpenAI, OpenRouter, or Ollama on this machine." },
  { value: "local", label: "Local Offline Only", line: "Nothing leaves this machine. Liber answers from its offline rules alone." },
];

const CLAUDE_MODELS = ["claude-sonnet-4-20250514", "claude-opus-4-20250514"] as const;
const GEMINI_MODELS = ["gemini-2.5-pro", "gemini-2.5-flash"] as const;
const ENDPOINTS = [
  { label: "Ollama", url: "http://localhost:11434/v1" },
  { label: "OpenRouter", url: "https://openrouter.ai/api/v1" },
  { label: "OpenAI", url: "https://api.openai.com/v1" },
] as const;

/** What you are editing. A key field holds only a new key you typed; empty leaves the saved one alone. */
interface Draft {
  readonly provider: AiProviderMode;
  readonly agyEnabled: boolean;
  readonly geminiDir: string;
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
      agyAcp: { enabled: draft.agyEnabled, geminiDir: draft.geminiDir.trim() || ".liberty-acp" },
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
                toast("Couldn’t reach the clipboard. Select the command and copy it.");
              });
          }}
        />
      </Tooltip>
    </div>
  );
}

/** The live readout at the top: the chain Liber answers through, a status lamp, and a test that times a round trip. */
function BrainStatus({ settings }: { settings: PublicLibertySettings }) {
  const chain = settings.environment.activeBackends;
  const thinking = chain.some((name) => name !== LOCAL);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<BackendTestResult | null>(null);
  const lamp: DotVariant = result ? (result.ok ? "live" : "attention") : thinking ? "positive" : "attention";
  const state = result ? (result.ok ? "Answering" : "Not answering") : thinking ? "Ready" : "Offline rules only";

  const test = () => {
    setTesting(true);
    testLiberBackend()
      .then(setResult)
      .catch((error: unknown) => {
        setResult({ ok: false, provider: chain[0] ?? "none", latencyMs: 0, message: error instanceof Error ? error.message : "The server didn’t answer." });
      })
      .finally(() => {
        setTesting(false);
      });
  };

  return (
    <Card padding="none" clip className="grid grid-cols-[minmax(0,1fr)_auto] @max-split/horizon:grid-cols-1">
      <div className="flex min-w-0 flex-col gap-4 px-5.5 pt-5 pb-5.5">
        <div className="flex items-center gap-2.5">
          <Dot variant={lamp} label={state} />
          <p className="text-label font-medium text-ink">{state}</p>
          <span aria-hidden="true" className="size-0.75 rounded-full bg-ink-4" />
          <p className="text-label text-ink-3">The chain Liber answers through, first to last</p>
        </div>
        {!thinking ? (
          <p className="text-body-sm text-pretty text-ink-2">No model is set up yet, so Liber answers from its offline rules. Turn on Antigravity ACP or add a key below, then test the connection.</p>
        ) : (
          <ol aria-label="Backend chain" className="flex flex-wrap items-center gap-x-1.5 gap-y-2">
            {chain.map((name, index) => (
              <li key={name} className="flex items-center gap-1.5">
                {index > 0 ? <ArrowRightIcon size={13} aria-hidden="true" className="shrink-0 text-ink-3" /> : null}
                <span
                  className={cn(
                    "inline-flex h-7.5 items-center gap-2 rounded-full ps-1.5 pe-3 text-label font-medium",
                    index === 0 ? "material-soft text-ink" : "bg-sunken text-ink-2 shadow-hairline",
                  )}
                >
                  <span className="grid size-4.5 place-items-center rounded-full bg-wash-2 text-micro font-medium text-ink-2 tabular-nums">{index + 1}</span>
                  {backendWords(name)}
                </span>
              </li>
            ))}
          </ol>
        )}
        {result ? (
          <p role="status" className={cn("arrive flex items-start gap-2 text-label text-pretty", result.ok ? "text-positive-text" : "text-attention-text")}>
            <span className="mt-1.5 shrink-0">
              <Dot variant={result.ok ? "positive" : "attention"} />
            </span>
            <span className="min-w-0">
              <span className="font-medium">{backendWords(result.provider)}</span>
              <span className="text-ink-2"> · {result.message}</span>
            </span>
          </p>
        ) : null}
      </div>
      <div className="flex min-w-60 flex-col justify-between gap-4 bg-sunken px-5.5 py-5 shadow-flush @max-split/horizon:shadow-rule">
        <div>
          <p className="text-caption font-medium text-ink-3">Round trip</p>
          <p className="mt-1.5 flex items-baseline gap-1.5" aria-live="polite">
            <span className="text-title-lg font-medium tracking-tight text-ink tabular-nums">{result && result.latencyMs > 0 ? result.latencyMs.toLocaleString() : "—"}</span>
            <span className="text-label text-ink-3">ms</span>
          </p>
        </div>
        <Button variant="secondary" size="md" icon={<LightningIcon />} loading={testing} onClick={test}>
          Test connection
        </Button>
      </div>
    </Card>
  );
}

function ProviderCard({
  icon,
  name,
  line,
  status,
  end,
  children,
  active,
}: {
  icon: ReactNode;
  name: string;
  line: string;
  status: ReactNode;
  end?: ReactNode;
  children: ReactNode;
  /** In the live chain right now. */
  active: boolean;
}) {
  return (
    <Card padding="none" className="flex min-w-0 flex-col">
      <div className="flex items-start gap-3 px-5 pt-4.5 pb-4">
        <Monogram size="md" current={active}>
          {icon}
        </Monogram>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="text-body font-medium tracking-tight text-ink">{name}</h3>
            {status}
          </div>
          <p className="mt-0.5 text-label text-pretty text-ink-3">{line}</p>
        </div>
        {end ? <div className="shrink-0 pt-0.5">{end}</div> : null}
      </div>
      <div className="flex flex-1 flex-col gap-4 px-5 pt-4 pb-5 shadow-rule">{children}</div>
    </Card>
  );
}

function KeyField({
  label,
  hasKey,
  preview,
  typed,
  clear,
  onTyped,
  onClear,
}: {
  label: string;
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
      label={label}
      aside={saved ? <span className="tabular-nums">Saved {preview}</span> : clear ? "Will be cleared" : "Not set"}
      hint={saved ? "Leave it empty to keep the saved key. A new one replaces it." : "Stored on this machine’s server only; Liber’s pages never see it."}
    >
      {({ id, describedBy }) => (
        <div className="flex items-center gap-2">
          <Field
            id={id}
            label={label}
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

function ModelField({ label, value, onChange, models, placeholder }: { label: string; value: string; onChange: (value: string) => void; models: readonly string[]; placeholder: string }) {
  return (
    <FormField label={label}>
      {({ id }) => (
        <div className="flex flex-col gap-2">
          <Field
            id={id}
            label={label}
            spellCheck={false}
            placeholder={placeholder}
            value={value}
            onChange={(event) => {
              onChange(event.target.value);
            }}
          />
          {models.length > 0 ? (
            <div role="group" aria-label={`Quick ${label.toLowerCase()} choices`} className="flex flex-wrap gap-1.5">
              {models.map((model) => (
                <ChipButton
                  key={model}
                  aria-pressed={value === model}
                  onClick={() => {
                    onChange(model);
                  }}
                  className="gap-1.5"
                >
                  {value === model ? <CheckIcon size={12} aria-hidden="true" /> : null}
                  <span className="tabular-nums">{model}</span>
                </ChipButton>
              ))}
            </div>
          ) : null}
        </div>
      )}
    </FormField>
  );
}

const statusTag = (tone: TagTone, words: string, icon?: ReactNode) => (
  <Tag tone={tone} {...(icon ? { icon } : {})}>
    {words}
  </Tag>
);

/**
 * AI Brain & Providers: the live chain and a timed test, the routing mode, and one card per provider. Edits stay in
 * a draft until saved; a key you type is never shown back, only its last four characters once the server has it.
 */
export function AiBrainTab({ settings, saving, update }: { settings: PublicLibertySettings; saving: boolean; update: (patch: SettingsUpdatePatch) => Promise<PublicLibertySettings> }) {
  const base = draftOf(settings.ai);
  const [draft, setDraft] = useState<Draft>(base);
  const env = settings.environment;
  const ai = settings.ai;
  const dirty = !sameDraft(draft, base);
  const mode = MODES.find((each) => each.value === draft.provider) ?? MODES[0];
  const chainHas = (needle: RegExp) => env.activeBackends.some((name) => needle.test(name.toLowerCase()));
  const endpointHost = hostOf(ai.openaiCompatible.url);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((last) => ({ ...last, [key]: value }));
  };
  const loginCommand = `agy acp --gemini-dir ${draft.geminiDir.trim() || ".liberty-acp"} --login`;

  const save = () => {
    update(patchOf(draft))
      .then((next) => {
        setDraft(draftOf(next.ai));
        toast("AI settings saved and live");
      })
      .catch(() => {
        toast("Couldn’t save. Check the server and try again.");
      });
  };

  return (
    <div className="flex flex-col gap-10">
      <BrainStatus settings={settings} />

      <WorkbenchSection title="Routing" description="Which brain answers. Whatever you choose, the constitution and the safety checks around Liber stay the same.">
        <SettingsCard>
          <SettingRow
            title="Provider mode"
            description={mode?.line}
            control={
              <Select
                label="Provider mode"
                value={draft.provider}
                options={MODES}
                onValueChange={(value) => {
                  const next = MODES.find((each) => each.value === value);
                  if (next) set("provider", next.value);
                }}
                className="w-64 @max-room-narrow/horizon:w-full"
              />
            }
          />
        </SettingsCard>
      </WorkbenchSection>

      <WorkbenchSection title="Providers" description="Set up as many as you like. In Auto, Liber uses them in this order and steps down when one fails.">
        <div className="grid grid-cols-2 gap-4 @max-split/horizon:grid-cols-1">
          <ProviderCard
            icon={<RocketLaunchIcon />}
            name="Antigravity ACP"
            line="The local agy acp bridge, on a signed-in profile of its own."
            active={chainHas(/^agy acp/)}
            status={
              <>
                {statusTag(env.agyInstalled ? "plain" : "attention", env.agyInstalled ? "Installed" : "Not found")}
                {env.agyInstalled ? statusTag(env.agyAuthReady ? "accent" : "attention", env.agyAuthReady ? "Ready" : "Login needed") : null}
              </>
            }
            end={
              <Switch
                label="Use Antigravity ACP"
                checked={draft.agyEnabled}
                onCheckedChange={(on) => {
                  set("agyEnabled", on);
                }}
              />
            }
          >
            <FormField label="Profile directory" hint="A folder name inside your home folder. Liberty keeps its own sign-in there, apart from yours.">
              {({ id, describedBy }) => (
                <Field
                  id={id}
                  label="Profile directory"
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
              <p className="text-label text-pretty text-ink-2">agy wasn’t found on this machine. Install Antigravity, then come back and test the connection.</p>
            ) : !env.agyAuthReady ? (
              <div className="flex flex-col gap-2">
                <p className="text-label text-pretty text-ink-2">Sign this profile in once from a terminal, then test the connection.</p>
                <CopyCommand command={loginCommand} />
              </div>
            ) : env.agyBin ? (
              <p className="truncate text-caption text-ink-3" title={env.agyBin}>
                Using {env.agyBin}
              </p>
            ) : null}
          </ProviderCard>

          <ProviderCard
            icon={<SparkleIcon />}
            name="Anthropic Claude"
            line="Claude through the Anthropic API, with your key."
            active={chainHas(/^anthropic ·/)}
            status={statusTag(ai.anthropic.hasApiKey ? "accent" : "plain", ai.anthropic.hasApiKey ? "Key saved" : "No key")}
          >
            <ModelField
              label="Model"
              placeholder="claude-sonnet-4-20250514"
              value={draft.anthropicModel}
              models={CLAUDE_MODELS}
              onChange={(value) => {
                set("anthropicModel", value);
              }}
            />
            <KeyField
              label="API key"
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
          </ProviderCard>

          <ProviderCard
            icon={<GoogleLogoIcon />}
            name="Google Gemini"
            line="Gemini through Google AI Studio, with your key."
            active={chainHas(/^gemini ·/)}
            status={statusTag(ai.gemini.hasApiKey ? "accent" : "plain", ai.gemini.hasApiKey ? "Key saved" : "No key")}
          >
            <ModelField
              label="Model"
              placeholder="gemini-2.5-pro"
              value={draft.geminiModel}
              models={GEMINI_MODELS}
              onChange={(value) => {
                set("geminiModel", value);
              }}
            />
            <KeyField
              label="API key"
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
          </ProviderCard>

          <ProviderCard
            icon={<PlugsConnectedIcon />}
            name="OpenAI-Compatible"
            line="Any endpoint that speaks the OpenAI API: Ollama here, OpenRouter, or OpenAI."
            active={endpointHost !== null && env.activeBackends.some((name) => name.endsWith(`(${endpointHost})`))}
            status={statusTag(draft.openaiUrl.trim() ? "plain" : "attention", draft.openaiUrl.trim() ? "Endpoint set" : "No endpoint")}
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
                  <div role="group" aria-label="Quick endpoints" className="flex flex-wrap gap-1.5">
                    {ENDPOINTS.map((endpoint) => (
                      <ChipButton
                        key={endpoint.label}
                        aria-pressed={draft.openaiUrl === endpoint.url}
                        onClick={() => {
                          set("openaiUrl", endpoint.url);
                        }}
                        className="gap-1.5"
                      >
                        {draft.openaiUrl === endpoint.url ? <CheckIcon size={12} aria-hidden="true" /> : <CubeIcon size={12} aria-hidden="true" />}
                        {endpoint.label}
                      </ChipButton>
                    ))}
                  </div>
                </div>
              )}
            </FormField>
            <ModelField
              label="Model"
              placeholder="llama3.1, gpt-4.1, anthropic/claude-sonnet-4"
              value={draft.openaiModel}
              models={[]}
              onChange={(value) => {
                set("openaiModel", value);
              }}
            />
            <KeyField
              label="API key"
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
          </ProviderCard>
        </div>
      </WorkbenchSection>

      <p className="-mt-4 flex items-center gap-2 text-caption text-ink-3">
        <BrainIcon size={14} aria-hidden="true" />
        Keys stay on this machine’s server. The pages you see only ever get the last four characters back.
      </p>

      <SaveBar
        open={dirty}
        note="Provider changes not saved"
        saveLabel="Save provider settings"
        saving={saving}
        onSave={save}
        onDiscard={() => {
          setDraft(base);
        }}
      />
    </div>
  );
}
