import { Button, Card, Tabs, Textarea, Tile, cn, toast } from "@liberty/ds";
import { ChatCircleDotsIcon, CompassToolIcon, CrownSimpleIcon, LightningIcon, PencilSimpleLineIcon, ShieldCheckIcon, WavesIcon } from "@phosphor-icons/react";
import type { Icon } from "@phosphor-icons/react";
import { useState } from "react";
import { ROOM_NAME, useShell } from "../shell/context";
import type { RailRoom } from "../shell/context";
import { RoomIcon } from "../shell/icons";
import { PERSONA_PRESET_TEMPLATES } from "../shell/settings-api";
import type { PersonaPreset, PersonaSettings, PublicLibertySettings, RoomInstructions, SettingsUpdatePatch } from "../shell/settings-api";
import { WorkbenchSection } from "../shell/workbench";
import { SaveBar } from "./parts";

const PRESETS: readonly { readonly id: PersonaPreset; readonly icon: Icon; readonly label: string; readonly summary: string }[] = [
  { id: "cofounder", icon: LightningIcon, label: PERSONA_PRESET_TEMPLATES.cofounder.label, summary: PERSONA_PRESET_TEMPLATES.cofounder.summary },
  { id: "socratic", icon: CompassToolIcon, label: PERSONA_PRESET_TEMPLATES.socratic.label, summary: PERSONA_PRESET_TEMPLATES.socratic.summary },
  { id: "calm", icon: WavesIcon, label: PERSONA_PRESET_TEMPLATES.calm.label, summary: PERSONA_PRESET_TEMPLATES.calm.summary },
  { id: "terse", icon: CrownSimpleIcon, label: PERSONA_PRESET_TEMPLATES.terse.label, summary: PERSONA_PRESET_TEMPLATES.terse.summary },
  { id: "custom", icon: PencilSimpleLineIcon, label: "Custom", summary: "Your own voice and rules, written below." },
];

const ROOMS: readonly RailRoom[] = ["today", "space", "learn", "inbox", "lockdown"];

const ROOM_PROMPT: Readonly<Record<RailRoom, string>> = {
  today: "How Liber plans your day: how many priorities, how it splits a brain-dump, when it nudges.",
  space: "How Liber works inside a project: specs, decisions, milestones, how candid to be about trade-offs.",
  learn: "How Liber teaches: when to ask before explaining, how hard to drill, what proves mastery.",
  inbox: "How Liber triages what comes in from outside: what counts as urgent, when to draft a reply.",
  lockdown: "How Liber holds a boundary with you: how firm, how brief, what it offers when you push.",
};

const LIMIT = { profile: 4000, tone: 1200, rules: 2400, room: 1200 } as const;

const samePersona = (a: PersonaSettings, b: PersonaSettings) =>
  a.preset === b.preset &&
  a.tone === b.tone &&
  a.rules === b.rules &&
  a.userProfile === b.userProfile &&
  ROOMS.every((room) => a.roomInstructions[room] === b.roomInstructions[room]);

function PresetTile({ preset, chosen, onChoose }: { preset: (typeof PRESETS)[number]; chosen: boolean; onChoose: () => void }) {
  const Glyph = preset.icon;
  return (
    <Tile selected={chosen} aria-pressed={chosen} onClick={onChoose} className="h-full min-h-31">
      <span className="flex h-full flex-col gap-3">
        <span className="flex items-center justify-between gap-2">
          <span
            aria-hidden="true"
            className={cn(
              "grid size-8 place-items-center rounded-xs transition-[background-color,color] duration-hover ease-out",
              chosen ? "material-charcoal" : "bg-sunken text-ink-2 shadow-hairline",
            )}
          >
            <Glyph size={16} weight={chosen ? "fill" : "regular"} />
          </span>
          <span
            aria-hidden="true"
            className={cn("size-1.75 rounded-full transition-[background-color,box-shadow] duration-hover ease-out", chosen ? "bg-accent shadow-dot-soft" : "bg-track")}
          />
        </span>
        <span className="mt-auto flex flex-col gap-0.5">
          <span className="text-body-sm font-medium text-ink">{preset.label}</span>
          <span className="text-caption text-pretty text-ink-3">{preset.summary}</span>
        </span>
      </span>
    </Tile>
  );
}

/**
 * Liber's persona and prompt: a preset to start from, then three plain-language fields (who you are, how Liber
 * should sound, the rules it keeps) and how it behaves in each room. All of it rides in the user-context layer.
 */
export function PersonaTab({ settings, saving, update }: { settings: PublicLibertySettings; saving: boolean; update: (patch: SettingsUpdatePatch) => Promise<PublicLibertySettings> }) {
  const { openLiber } = useShell();
  const base = settings.persona;
  const [draft, setDraft] = useState<PersonaSettings>(base);
  const [room, setRoom] = useState<RailRoom>("today");
  // Bumped when a preset rewrites the fields, so their words arrive with a soft swap rather than a jump.
  const [applied, setApplied] = useState(0);
  const dirty = !samePersona(draft, base);

  const choose = (preset: PersonaPreset) => {
    if (preset === "custom") {
      setDraft((last) => ({ ...last, preset }));
      return;
    }
    const template = PERSONA_PRESET_TEMPLATES[preset];
    setDraft((last) => ({ ...last, preset, tone: template.tone, rules: template.rules }));
    setApplied((n) => n + 1);
  };

  // Rewriting a preset's voice or rules makes it your own.
  const edit = (field: "tone" | "rules", value: string) => {
    setDraft((last) => ({ ...last, [field]: value, preset: "custom" }));
  };

  const setRoomWords = (value: string) => {
    setDraft((last) => ({ ...last, roomInstructions: { ...last.roomInstructions, [room]: value } as RoomInstructions }));
  };

  const save = () => {
    update({ persona: { ...draft } })
      .then((next) => {
        setDraft(next.persona);
        toast("Persona saved. Liber speaks this way from your next message.");
      })
      .catch(() => {
        toast("Couldn’t save. Check the server and try again.");
      });
  };

  const roomTabs = ROOMS.map((id) => ({
    id,
    label: ROOM_NAME[id],
    icon: <RoomIcon room={id} size={15} />,
    dot: draft.roomInstructions[id] !== base.roomInstructions[id],
    dotLabel: "Not saved",
  }));

  return (
    <div className="flex flex-col gap-10">
      <WorkbenchSection
        title="Persona preset"
        description="A starting voice. Choosing one rewrites the tone and rules below; change either and it becomes your own."
        actions={
          <Button
            variant="secondary"
            size="sm"
            icon={<ChatCircleDotsIcon />}
            onClick={() => {
              openLiber();
            }}
          >
            Test in Liber
          </Button>
        }
      >
        <div role="group" aria-label="Persona preset" className="grid grid-cols-5 gap-3 @max-split/horizon:grid-cols-2 @max-room-narrow/horizon:grid-cols-1">
          {PRESETS.map((preset) => (
            <PresetTile
              key={preset.id}
              preset={preset}
              chosen={draft.preset === preset.id}
              onChoose={() => {
                choose(preset.id);
              }}
            />
          ))}
        </div>
      </WorkbenchSection>

      <div className="grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] items-start gap-6 @max-split/horizon:grid-cols-1">
        <WorkbenchSection title="Who Liber is talking to" description="Plain words, as you would brief a new co-founder. Liber reads them before every answer.">
          <Card padding="none">
            <div className="flex flex-col gap-6 px-5 pt-5 pb-5.5">
              <Textarea
                label="About you, your profile and projects"
                hint="What you are building, what you are learning, and what good looks like this season."
                autoGrow
                rows={4}
                maxLength={LIMIT.profile}
                value={draft.userProfile}
                onChange={(event) => {
                  setDraft((last) => ({ ...last, userProfile: event.target.value }));
                }}
              />
              <div key={applied} className="flex flex-col gap-6 text-swap">
                <Textarea
                  label="Voice and communication tone"
                  hint="How Liber sounds: direct or gentle, brief or thorough."
                  autoGrow
                  rows={3}
                  maxLength={LIMIT.tone}
                  value={draft.tone}
                  onChange={(event) => {
                    edit("tone", event.target.value);
                  }}
                />
                <Textarea
                  label="Core personal rules"
                  hint="What Liber always or never does with you, one rule per line."
                  autoGrow
                  rows={4}
                  maxLength={LIMIT.rules}
                  value={draft.rules}
                  onChange={(event) => {
                    edit("rules", event.target.value);
                  }}
                />
              </div>
            </div>
          </Card>
        </WorkbenchSection>

        <WorkbenchSection title="Per-room behavior" description="How Liber acts in each room, on top of the voice on the left.">
          <Card padding="none" className="flex flex-col">
            <div className="px-3.5 pt-3">
              <Tabs
                variant="pill"
                label="Room"
                items={roomTabs}
                value={room}
                onValueChange={(id) => {
                  const next = ROOMS.find((each) => each === id);
                  if (next) setRoom(next);
                }}
              />
            </div>
            <div key={room} className="px-5 pt-4 pb-5.5 text-swap">
              <Textarea
                label={`How Liber acts in ${ROOM_NAME[room]}`}
                hint={ROOM_PROMPT[room]}
                autoGrow
                rows={6}
                maxLength={LIMIT.room}
                value={draft.roomInstructions[room]}
                onChange={(event) => {
                  setRoomWords(event.target.value);
                }}
              />
            </div>
          </Card>
          <Card variant="inset" padding="none">
            <div className="flex items-start gap-3 px-4.5 py-4">
              <ShieldCheckIcon size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-positive-text" />
              <div className="min-w-0">
                <p className="text-label font-medium text-ink">Your persona can’t loosen Liber’s safety</p>
                <p className="mt-1 text-label text-pretty text-ink-3">
                  Everything here rides in the user-context layer. Liber’s constitution and its prompt-injection containment sit above it and stay fixed, so a
                  persona shapes tone and focus but never unlocks tools, skips a confirmation, or makes outside words into orders.
                </p>
              </div>
            </div>
          </Card>
        </WorkbenchSection>
      </div>

      <SaveBar
        open={dirty}
        note="Persona changes not saved"
        saveLabel="Save persona"
        saving={saving}
        onSave={save}
        onDiscard={() => {
          setDraft(base);
          setApplied((n) => n + 1);
        }}
      />
    </div>
  );
}
