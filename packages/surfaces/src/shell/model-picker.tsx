import { Button, NavItem, Popover, Segmented, SlidersIcon, toast } from "@liberty/ds";
import { useState } from "react";
import { useShell } from "./context";
import {
  agyModelsOf,
  effectiveEffortFor,
  effortOptionsForModel,
  isThoughtLevel,
  quotaGroupForModel,
  quotaWindowsOf,
  useAgyUsage,
  useLibertySettings,
} from "./settings-api";
import type { AgyQuotaGroup, AiProviderMode, PublicLibertySettings, SettingsUpdatePatch } from "./settings-api";

type Ai = PublicLibertySettings["ai"];

/** Liber is answering through Antigravity: chosen outright, or first in line under Auto. */
const onAgy = (settings: PublicLibertySettings): boolean =>
  settings.ai.provider === "agy_acp" || (settings.ai.provider === "auto" && settings.ai.agyAcp.enabled && settings.environment.agyInstalled);

function levelWords(settings: PublicLibertySettings): string | null {
  const models = agyModelsOf(settings);
  const options = effortOptionsForModel(models, settings.ai.agyAcp.model);
  if (options.length === 0) return null;
  const effective = effectiveEffortFor(models, settings.ai.agyAcp.model, settings.ai.agyAcp.thoughtLevel);
  return options.find((each) => each.id === effective)?.label ?? null;
}

function modelQuotaLabel(groups: readonly AgyQuotaGroup[] | null | undefined, modelId: string, modelName: string): string | undefined {
  const { fiveHour, weekly } = quotaWindowsOf(quotaGroupForModel(groups, modelId, modelName));
  if (!fiveHour && !weekly) return undefined;
  const parts: string[] = [];
  if (fiveHour) parts.push(`5h ${String(Math.round(fiveHour.remaining * 100))}%`);
  if (weekly) parts.push(`Wk ${String(Math.round(weekly.remaining * 100))}%`);
  return parts.join(" · ");
}

/** The model's name and, when it has one, its effort in lighter grey (`Gemini 4 Neon  Extra`). */
function activeParts(settings: PublicLibertySettings): { readonly name: string; readonly effort: string | null } {
  const { ai } = settings;
  if (onAgy(settings)) {
    const name = agyModelsOf(settings).find((each) => each.id === ai.agyAcp.model)?.name ?? (ai.agyAcp.model || "Antigravity");
    return { name, effort: levelWords(settings) };
  }
  switch (ai.provider) {
    case "anthropic":
      return { name: ai.anthropic.model || "Anthropic", effort: null };
    case "gemini":
      return { name: ai.gemini.model || "Google Gemini", effort: null };
    case "openai_compatible":
      return { name: ai.openaiCompatible.model || "OpenAI-compatible", effort: null };
    case "local":
      return { name: "Offline only", effort: null };
    case "auto":
    case "agy_acp":
      return { name: "Auto", effort: null };
  }
}

interface ProviderChoice {
  readonly value: Exclude<AiProviderMode, "agy_acp">;
  readonly label: string;
  readonly detail: string | null;
}

const isLocalEndpoint = (url: string): boolean => /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\b/i.test(url.trim());

/** Providers with a key or a local endpoint set, then Auto and Offline only, which always work. */
function providerChoices(ai: Ai): readonly ProviderChoice[] {
  const out: ProviderChoice[] = [{ value: "auto", label: "Auto", detail: "Best available" }];
  if (ai.anthropic.hasApiKey) out.push({ value: "anthropic", label: "Anthropic", detail: ai.anthropic.model || null });
  if (ai.gemini.hasApiKey) out.push({ value: "gemini", label: "Google Gemini", detail: ai.gemini.model || null });
  if (ai.openaiCompatible.url.trim() && (ai.openaiCompatible.hasApiKey || isLocalEndpoint(ai.openaiCompatible.url))) {
    out.push({ value: "openai_compatible", label: "OpenAI-compatible", detail: ai.openaiCompatible.model || null });
  }
  out.push({ value: "local", label: "Offline only", detail: "No external calls" });
  return out;
}

/**
 * The model Liber answers with, one press from the composer: plain words in the composer's bottom row naming the live model and its effort in lighter grey,
 * and a popover that grows out of it listing agy's models, the reasoning effort, the other providers that are set up,
 * and the way to Settings. The chosen row is a sunken fill in full ink, never a tick; hairlines, not eyebrows,
 * separate the groups. Every choice saves at once through the shared settings store, so Settings shows it too and the warm
 * agy worker swaps models without a restart.
 */
export function ModelPicker() {
  const { openSettings } = useShell();
  const { settings, update } = useLibertySettings();
  const [open, setOpen] = useState(false);
  const agyActive = settings ? onAgy(settings) : false;
  const { usage } = useAgyUsage(Boolean(settings && settings.environment.agyInstalled && settings.environment.agyAuthReady));
  if (!settings) return null;
  const { ai, environment } = settings;
  const models = agyModelsOf(settings);
  const effortOptions = effortOptionsForModel(models, ai.agyAcp.model);
  const activeEffort = effectiveEffortFor(models, ai.agyAcp.model, ai.agyAcp.thoughtLevel);
  const activeQuota = usage[ai.agyAcp.geminiDir];

  const save = (patch: SettingsUpdatePatch, said: string | null) => {
    update(patch)
      .then(() => {
        if (said) toast(said);
      })
      .catch(() => {
        toast("Couldn’t switch. Try again.");
      });
  };

  const active = activeParts(settings);
  const fullLabel = active.effort ? `${active.name} ${active.effort}` : active.name;

  return (
    <Popover
      label="Choose Liber’s model"
      side="top"
      align="start"
      size="sm"
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant="ghost" size="sm" aria-label={`Model: ${fullLabel}`} className="max-w-full min-w-0 gap-1.5">
          <span className="min-w-0 truncate">{active.name}</span>
          {active.effort ? <span className="shrink-0 text-body-sm text-ink-3">{active.effort}</span> : null}
        </Button>
      }
    >
      <Popover.Header title="Model" meta={agyActive ? "Antigravity" : providerChoices(ai).find((each) => each.value === ai.provider)?.label} />
      {environment.agyInstalled ? (
        <div role="group" aria-label="Antigravity models" className="flex flex-col gap-0.5">
          {models.map((model) => {
            const current = agyActive && ai.agyAcp.model === model.id;
            const quota = modelQuotaLabel(activeQuota, model.id, model.name);
            return (
              <NavItem
                key={model.id}
                label={model.name}
                pressed={current}
                surface="raised"
                {...(quota ? { trailing: quota } : {})}
                onClick={() => {
                  setOpen(false);
                  if (current) return;
                  const nextEffort = effectiveEffortFor(models, model.id, ai.agyAcp.thoughtLevel);
                  save(
                    { ai: { provider: ai.provider === "auto" ? "auto" : "agy_acp", agyAcp: { enabled: true, model: model.id, thoughtLevel: nextEffort } } },
                    `Model: ${model.name}`,
                  );
                }}
              />
            );
          })}
        </div>
      ) : null}
      {agyActive && effortOptions.length > 0 ? (
        <div className="px-1 pt-2 pb-1">
          <Segmented
            label="Reasoning effort"
            value={activeEffort}
            options={effortOptions.map((each) => ({ value: each.id, label: each.label }))}
            onValueChange={(value) => {
              if (isThoughtLevel(value) && value !== ai.agyAcp.thoughtLevel) save({ ai: { agyAcp: { thoughtLevel: value } } }, null);
            }}
            className="w-full"
          />
        </div>
      ) : null}
      <div role="group" aria-label="Providers" className="mt-1.5 flex flex-col gap-0.5 pt-1.5 border-t border-line">
        {providerChoices(ai).map((choice) => {
          // Under Auto both read as on: Auto routes, and the agy model above answers first.
          const current = ai.provider === choice.value;
          return (
            <NavItem
              key={choice.value}
              label={choice.label}
              pressed={current}
              surface="raised"
              trailing={choice.detail}
              onClick={() => {
                setOpen(false);
                if (current) return;
                save({ ai: { provider: choice.value } }, `Model: ${choice.label}`);
              }}
            />
          );
        })}
      </div>
      <div className="mt-1.5 flex flex-col pt-1.5 border-t border-line">
        <NavItem
          label="Manage providers and keys"
          surface="raised"
          icon={<SlidersIcon size={16} />}
          onClick={() => {
            setOpen(false);
            openSettings("brain");
          }}
        />
      </div>
    </Popover>
  );
}
