import { Button, Segmented, Select, ShieldIcon, SparkIcon, Textarea, toast } from "@liberty/ds";
import { useState } from "react";
import { ROOM_NAME, useShell } from "../shell/context";
import { GET_TO_KNOW_ME } from "../shell/get-to-know";
import type { RailRoom } from "../shell/context";
import { PERSONA_PRESET_TEMPLATES } from "../shell/settings-api";
import type { PersonaPreset, PersonaSettings, PublicLibertySettings, RoomInstructions, SettingsUpdatePatch } from "../shell/settings-api";
import { SaveBar, SettingRow, SettingsGroup, SettingsPage } from "./parts";

const PRESETS: readonly { readonly value: PersonaPreset; readonly label: string; readonly summary: string }[] = [
  { value: "cofounder", label: PERSONA_PRESET_TEMPLATES.cofounder.label, summary: PERSONA_PRESET_TEMPLATES.cofounder.summary },
  { value: "socratic", label: PERSONA_PRESET_TEMPLATES.socratic.label, summary: PERSONA_PRESET_TEMPLATES.socratic.summary },
  { value: "calm", label: PERSONA_PRESET_TEMPLATES.calm.label, summary: PERSONA_PRESET_TEMPLATES.calm.summary },
  { value: "terse", label: PERSONA_PRESET_TEMPLATES.terse.label, summary: PERSONA_PRESET_TEMPLATES.terse.summary },
  { value: "custom", label: "Custom", summary: "Your own tone and rules." },
];

const ROOMS: readonly RailRoom[] = ["today", "space", "learn", "inbox", "lockdown"];

const ROOM_PROMPT: Readonly<Record<RailRoom, string>> = {
  today: "Priority limits, daily planning, and nudges.",
  space: "Specs, decisions, and roadmap feedback.",
  learn: "Question depth, drill pace, and mastery bar.",
  inbox: "Urgency thresholds and reply drafts.",
  lockdown: "Tone and firmness during focus sessions.",
};

const LIMIT = { profile: 4000, tone: 1200, rules: 2400, room: 1200 } as const;

const isPreset = (value: string): value is PersonaPreset => PRESETS.some((preset) => preset.value === value);
const isRoom = (value: string): value is RailRoom => ROOMS.some((room) => room === value);

const samePersona = (a: PersonaSettings, b: PersonaSettings) =>
  a.preset === b.preset &&
  a.tone === b.tone &&
  a.rules === b.rules &&
  a.userProfile === b.userProfile &&
  ROOMS.every((room) => a.roomInstructions[room] === b.roomInstructions[room]);

/**
 * Persona: one column. A preset to start from, then who you are, how Liber sounds and the rules it keeps, then
 * one field per room behind a switch of rooms, each marked while it has unsaved words. All of it rides in the
 * user-context layer; the safety layer under it never moves.
 */
export function PersonaTab({ settings, saving, update }: { settings: PublicLibertySettings; saving: boolean; update: (patch: SettingsUpdatePatch) => Promise<PublicLibertySettings> }) {
  const { openLiber, ask } = useShell();
  const base = settings.persona;
  const [draft, setDraft] = useState<PersonaSettings>(base);
  const [room, setRoom] = useState<RailRoom>("today");
  // Bumped when a preset rewrites the fields, so their words arrive with a soft swap rather than a jump.
  const [applied, setApplied] = useState(0);
  const dirty = !samePersona(draft, base);
  const preset = PRESETS.find((each) => each.value === draft.preset) ?? PRESETS[0];
  const roomDirty = (id: RailRoom) => draft.roomInstructions[id] !== base.roomInstructions[id];

  const choose = (value: string) => {
    if (!isPreset(value)) return;
    if (value === "custom") {
      setDraft((last) => ({ ...last, preset: value }));
      return;
    }
    const template = PERSONA_PRESET_TEMPLATES[value];
    setDraft((last) => ({ ...last, preset: value, tone: template.tone, rules: template.rules }));
    setApplied((n) => n + 1);
  };

  // Rewriting a preset's voice or rules makes it your own.
  const edit = (field: "tone" | "rules", value: string) => {
    setDraft((last) => ({ ...last, [field]: value, preset: "custom" }));
  };

  const setRoomWords = (value: string) => {
    setDraft((last) => ({ ...last, roomInstructions: { ...last.roomInstructions, [room]: value } as RoomInstructions }));
  };

  const pickRoom = (value: string) => {
    if (isRoom(value)) setRoom(value);
  };

  const save = () => {
    update({
      persona: {
        preset: draft.preset,
        tone: draft.tone,
        rules: draft.rules,
        userProfile: draft.userProfile,
        roomInstructions: draft.roomInstructions,
      },
    })
      .then((next) => {
        setDraft(next.persona);
        toast("Persona saved.");
      })
      .catch(() => {
        toast("Save failed. Try again.");
      });
  };

  return (
    <SettingsPage
      title="Persona"
      line="Liber’s voice, context about you, and per-room instructions."
      actions={
        <Button
          variant="secondary"
          size="sm"
          icon={<SparkIcon />}
          onClick={() => {
            openLiber();
          }}
        >
          Test in Liber
        </Button>
      }
    >
      <SettingsGroup title="Voice">
        <SettingRow
          title="Preset"
          description={preset?.summary}
          control={
            <Select label="Persona preset" size="sm" value={draft.preset} options={PRESETS} onValueChange={choose} className="w-52 @max-room-narrow/horizon:w-full" />
          }
        />
        <div className="px-5 pt-4.5 pb-5">
          <Textarea
            label="About you"
            hint="Projects, goals, and context—or let Liber interview you."
            autoGrow
            rows={3}
            maxLength={LIMIT.profile}
            value={draft.userProfile}
            onChange={(event) => {
              setDraft((last) => ({ ...last, userProfile: event.target.value }));
            }}
          />
          <Button
            variant="secondary"
            size="sm"
            icon={<SparkIcon />}
            className="mt-3"
            onClick={() => {
              ask(GET_TO_KNOW_ME);
            }}
          >
            Get to know me
          </Button>
        </div>
        <div key={applied} className="text-swap divide-y divide-line">
          <div className="px-5 pt-4.5 pb-5">
            <Textarea
              label="Tone"
              autoGrow
              rows={2}
              maxLength={LIMIT.tone}
              value={draft.tone}
              onChange={(event) => {
                edit("tone", event.target.value);
              }}
            />
          </div>
          <div className="px-5 pt-4.5 pb-5">
            <Textarea
              label="Rules"
              hint="One per line."
              autoGrow
              rows={3}
              maxLength={LIMIT.rules}
              value={draft.rules}
              onChange={(event) => {
                edit("rules", event.target.value);
              }}
            />
          </div>
        </div>
      </SettingsGroup>

      <SettingsGroup
        title="Room instructions"
        note={
          <>
            <span className="inline-grid shrink-0">
              <ShieldIcon size={14} />
            </span>
            Persona shapes tone and focus. Permissions, confirmations, and isolation rules stay fixed.
          </>
        }
      >
        <div className="flex flex-col gap-4 px-5 pt-4 pb-5">
          <div className="@max-room-narrow/horizon:hidden">
            <Segmented
              label="Room"
              value={room}
              onValueChange={pickRoom}
              options={ROOMS.map((id) => ({
                value: id,
                ariaLabel: roomDirty(id) ? `${ROOM_NAME[id]}, not saved` : ROOM_NAME[id],
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    {ROOM_NAME[id]}
                    {roomDirty(id) ? <span aria-hidden="true" className="size-1.5 rounded-full bg-accent" /> : null}
                  </span>
                ),
              }))}
            />
          </div>
          <div className="hidden @max-room-narrow/horizon:block">
            <Select
              label="Room"
              value={room}
              onValueChange={pickRoom}
              options={ROOMS.map((id) => ({ value: id, label: roomDirty(id) ? `${ROOM_NAME[id]} · not saved` : ROOM_NAME[id] }))}
              className="w-full"
            />
          </div>
          <div key={room} className="text-swap">
            <Textarea
              label={`In ${ROOM_NAME[room]}`}
              hint={ROOM_PROMPT[room]}
              autoGrow
              rows={4}
              maxLength={LIMIT.room}
              value={draft.roomInstructions[room]}
              onChange={(event) => {
                setRoomWords(event.target.value);
              }}
            />
          </div>
        </div>
      </SettingsGroup>

      <SaveBar
        open={dirty}
        note="Unsaved changes"
        saveLabel="Save"
        saving={saving}
        onSave={save}
        onDiscard={() => {
          setDraft(base);
          setApplied((n) => n + 1);
        }}
      />
    </SettingsPage>
  );
}
