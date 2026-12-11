import { ChevronDownIcon, ChipButton, NavItem, Popover, Segmented, SlidersIcon, toast } from "@liberty/ds";
import { useState } from "react";
import { useShell } from "./context";
import { THOUGHT_LEVELS, agyModelsOf, isThoughtLevel, useLibertySettings } from "./settings-api";
import type { AiProviderMode, PublicLibertySettings, SettingsUpdatePatch } from "./settings-api";

type Ai = PublicLibertySettings["ai"];

/** Liber is answering through Antigravity: chosen outright, or first in line under Auto. */
const onAgy = (settings: PublicLibertySettings): boolean =>
  settings.ai.provider === "agy_acp" || (settings.ai.provider === "auto" && settings.ai.agyAcp.enabled && settings.environment.agyInstalled);

const levelWords = (ai: Ai): string => THOUGHT_LEVELS.find((each) => each.value === ai.agyAcp.thoughtLevel)?.label ?? "High";

/** What the trigger says: the model and its effort, the provider and its model, or that Liber is offline. */
function activeWords(settings: PublicLibertySettings): string {
  const { ai } = settings;
  if (onAgy(settings)) {
    const name = agyModelsOf(settings).find((each) => each.id === ai.agyAcp.model)?.name ?? (ai.agyAcp.model || "Antigravity");
    return `${name} · ${levelWords(ai)}`;
  }
  switch (ai.provider) {
    case "anthropic":
      return ai.anthropic.model || "Anthropic";
    case "gemini":
      return ai.gemini.model || "Google Gemini";
    case "openai_compatible":
      return ai.openaiCompatible.model || "OpenAI-compatible";
    case "local":
      return "Offline only";
    case "auto":
    case "agy_acp":
      return "Auto";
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
 * The model Liber answers with, one press from the composer: a hairline pill that sits in the composer's bottom bar naming the live model and its effort,
 * and a popover that grows out of it listing agy's models, the reasoning effort, the other providers that are set up,
 * and the way to Settings. The chosen row is a sunken fill in full ink, never a tick; hairlines, not eyebrows,
 * separate the groups. Every choice saves at once through the shared settings store, so Settings shows it too and the warm
 * agy worker swaps models without a restart.
 */
export function ModelPicker() {
  const { openSettings } = useShell();
  const { settings, update } = useLibertySettings();
  const [open, setOpen] = useState(false);
  if (!settings) return null;
  const { ai, environment } = settings;
  const agyActive = onAgy(settings);

  const save = (patch: SettingsUpdatePatch, said: string | null) => {
    update(patch)
      .then(() => {
        if (said) toast(said);
      })
      .catch(() => {
        toast("Couldn’t switch. Try again.");
      });
  };

  return (
    <Popover
      label="Choose Liber’s model"
      side="top"
      align="start"
      size="sm"
      open={open}
      onOpenChange={setOpen}
      trigger={
        <ChipButton variant="line" aria-label={`Model: ${activeWords(settings)}`} className="max-w-full min-w-0 gap-1.5">
          <span className="min-w-0 truncate tabular-nums">{activeWords(settings)}</span>
          <span aria-hidden="true" className="inline-grid shrink-0 text-ink-3">
            <ChevronDownIcon size={14} />
          </span>
        </ChipButton>
      }
    >
      <Popover.Header title="Model" meta={agyActive ? "Antigravity" : providerChoices(ai).find((each) => each.value === ai.provider)?.label} />
      {environment.agyInstalled ? (
        <div role="group" aria-label="Antigravity models" className="flex flex-col gap-0.5">
          {agyModelsOf(settings).map((model) => {
            const current = agyActive && ai.agyAcp.model === model.id;
            return (
              <NavItem
                key={model.id}
                label={model.name}
                pressed={current}
                surface="raised"
                onClick={() => {
                  setOpen(false);
                  if (current) return;
                  save({ ai: { provider: ai.provider === "auto" ? "auto" : "agy_acp", agyAcp: { enabled: true, model: model.id } } }, `Model: ${model.name}`);
                }}
              />
            );
          })}
        </div>
      ) : null}
      {agyActive ? (
        <div className="px-1 pt-2 pb-1">
          <Segmented
            label="Reasoning effort"
            value={ai.agyAcp.thoughtLevel}
            options={THOUGHT_LEVELS}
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
