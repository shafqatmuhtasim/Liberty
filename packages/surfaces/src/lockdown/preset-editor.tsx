import { Button, ChipButton, Field, NavItem, Switch, toast } from "@liberty/ds";
import { AppWindowIcon, FloppyDiskIcon, GlobeSimpleIcon, LockSimpleIcon, MoonStarsIcon, PlusIcon, SealCheckIcon, TrashIcon, XIcon } from "@phosphor-icons/react";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import type { LockdownConfig, LockdownPresetConfig } from "../shell/settings-api";
import { Lamp, Panel, PanelHead } from "./instrument";
import { CAP_HOURS, EXACT_PATH_NOTE, durationShort, isFullPath } from "./presets";

const QUICK_MINUTES = [45, 90, 120, 240, 480] as const;

/** example.com from "https://www.example.com/feed", or null when it isn't a site. */
function cleanDomain(raw: string): string | null {
  const host = raw
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/^www\./, "")
    .replace(/[/?#].*$/, "");
  return /^(?:localhost|(?:[a-z\d-]+\.)+[a-z]{2,})$/.test(host) ? host : null;
}

/** Discord.exe, or a full path such as C:\Games\Steam\steam.exe. */
function cleanProcess(raw: string): string | null {
  const value = raw.trim().replace(/^"|"$/g, "");
  return /\.exe$/i.test(value) && !/[<>|*?]/.test(value) ? value : null;
}

const iconFor = (preset: LockdownPresetConfig) => (preset.strict || /bed|sleep|night/i.test(preset.name) ? <MoonStarsIcon size={16} /> : <LockSimpleIcon size={16} />);

/** A list of chips, each one press from gone, with a field at its foot that adds one more. */
function ChipList({
  title,
  icon,
  items,
  placeholder,
  clean,
  invalid,
  onChange,
  note,
}: {
  title: string;
  icon: ReactNode;
  items: readonly string[];
  placeholder: string;
  clean: (raw: string) => string | null;
  invalid: string;
  onChange: (next: readonly string[]) => void;
  note?: ReactNode;
}) {
  const id = useId();
  const [text, setText] = useState("");
  const add = () => {
    const parts = text.split(/[\s,]+/).filter(Boolean);
    const cleaned = parts.map(clean);
    const good = cleaned.filter((each): each is string => each !== null && !items.includes(each));
    if (parts.length > 0 && cleaned.some((each) => each === null)) toast(invalid);
    if (good.length > 0) onChange([...items, ...new Set(good)]);
    setText("");
  };
  return (
    <div className="flex flex-col gap-3 border-t border-line px-5 py-4.5">
      <h3 id={id} className="flex items-center gap-1.5 text-label font-medium text-ink">
        <span aria-hidden="true" className="inline-grid text-ink-3">
          {icon}
        </span>
        {title}
        <span className="ms-auto text-caption font-regular text-ink-3 tabular-nums">{items.length}</span>
      </h3>
      {items.length > 0 ? (
        <ul aria-labelledby={id} className="flex flex-wrap gap-1.5">
          {items.map((item) => (
            <li key={item} className="flex max-w-full min-w-0">
              <ChipButton
                aria-label={`Remove ${item}`}
                onClick={() => {
                  onChange(items.filter((each) => each !== item));
                }}
                className="max-w-full"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate">{item}</span>
                  <XIcon size={12} aria-hidden="true" className="shrink-0 text-ink-3" />
                </span>
              </ChipButton>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-caption text-ink-3">None yet.</p>
      )}
      <form
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <Field
          label={`Add to ${title}`}
          placeholder={placeholder}
          autoComplete="off"
          spellCheck={false}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
          }}
          className="min-w-0 flex-1"
        />
        <Button type="submit" variant="secondary" size="sm" icon={<PlusIcon />} disabled={!text.trim()}>
          Add
        </Button>
      </form>
      {note ? <p className="text-caption text-ink-3">{note}</p> : null}
    </div>
  );
}

function blankPreset(): LockdownPresetConfig {
  return {
    id: `preset-${Date.now().toString(36)}`,
    name: "New preset",
    tagline: "",
    defaultMinutes: 90,
    domains: [],
    processes: [],
    allowUrls: [],
    strict: false,
  };
}

/** The whole of one preset, laid out to edit: its name and line, how long it runs, how hard it holds, and its three lists. */
function Editor({
  preset,
  dirty,
  saved,
  saving,
  canDelete,
  onChange,
  onSave,
  onDiscard,
  onDelete,
}: {
  preset: LockdownPresetConfig;
  dirty: boolean;
  saved: boolean;
  saving: boolean;
  canDelete: boolean;
  onChange: (patch: Partial<LockdownPresetConfig>) => void;
  onSave: () => void;
  onDiscard: () => void;
  onDelete: () => void;
}) {
  const id = useId();
  const [confirming, setConfirming] = useState(false);
  const minutesOk = preset.defaultMinutes > 0 && preset.defaultMinutes <= CAP_HOURS * 60;
  const ready = preset.name.trim().length > 0 && minutesOk;
  const names = preset.processes.filter((each) => !isFullPath(each)).length;
  return (
    <Panel label={`Edit ${preset.name}`}>
      <PanelHead
        title={preset.name.trim() || "Untitled preset"}
        line={saved ? "Saved on the server. Changes apply to the next lock you arm with it." : "Not saved yet."}
        trailing={
          dirty ? (
            <span className="inline-flex items-center gap-1.5 text-caption text-ink-3">
              <Lamp on />
              Unsaved
            </span>
          ) : null
        }
      />
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] gap-x-4 gap-y-3 px-5 pt-4 pb-5 @max-room-narrow/horizon:grid-cols-1">
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={`${id}-name`} className="text-caption font-medium text-ink-3">
            Name
          </label>
          <Field
            id={`${id}-name`}
            label="Preset name"
            autoComplete="off"
            maxLength={40}
            value={preset.name}
            onChange={(event) => {
              onChange({ name: event.target.value });
            }}
            className="w-full"
          />
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={`${id}-line`} className="text-caption font-medium text-ink-3">
            What it’s for
          </label>
          <Field
            id={`${id}-line`}
            label="Tagline"
            placeholder="Blocks feeds and video. Keeps docs and the terminal open."
            autoComplete="off"
            maxLength={120}
            value={preset.tagline}
            onChange={(event) => {
              onChange({ tagline: event.target.value });
            }}
            className="w-full"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-line px-5 py-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-minutes`} className="text-caption font-medium text-ink-3">
            Default length, minutes
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <Field
              id={`${id}-minutes`}
              label="Default minutes"
              inputMode="numeric"
              autoComplete="off"
              value={String(preset.defaultMinutes || "")}
              onChange={(event) => {
                onChange({ defaultMinutes: Number(event.target.value.replace(/[^\d]/g, "").slice(0, 4)) || 0 });
              }}
              className="w-24"
            />
            {QUICK_MINUTES.map((minutes) => (
              <ChipButton
                key={minutes}
                aria-pressed={preset.defaultMinutes === minutes}
                onClick={() => {
                  onChange({ defaultMinutes: minutes });
                }}
              >
                <span className="flex items-center gap-1.5 tabular-nums">
                  {preset.defaultMinutes === minutes ? <Lamp on /> : null}
                  {durationShort(minutes)}
                </span>
              </ChipButton>
            ))}
          </div>
          {minutesOk ? null : <p className="text-caption text-attention-text">Between 1 minute and {CAP_HOURS} hours.</p>}
        </div>
        <div className="ms-auto flex items-center gap-3 @max-room-narrow/horizon:ms-0">
          <span className="flex flex-col items-end text-end @max-room-narrow/horizon:items-start @max-room-narrow/horizon:text-start">
            <span className="text-label font-medium text-ink">Strict</span>
            <span className="text-caption text-ink-3">A hard wall, such as sleep</span>
          </span>
          <Switch
            label="Strict preset"
            checked={preset.strict}
            onCheckedChange={(strict) => {
              onChange({ strict });
            }}
          />
        </div>
      </div>

      <ChipList
        title="Blocked sites"
        icon={<GlobeSimpleIcon size={14} />}
        items={preset.domains}
        placeholder="youtube.com, x.com"
        clean={cleanDomain}
        invalid="Only sites like youtube.com were added."
        onChange={(domains) => {
          onChange({ domains });
        }}
      />
      <ChipList
        title="Blocked Windows apps"
        icon={<AppWindowIcon size={14} />}
        items={preset.processes}
        placeholder="C:\Program Files\Steam\steam.exe"
        clean={cleanProcess}
        invalid="Only .exe apps were added."
        onChange={(processes) => {
          onChange({ processes });
        }}
        note={names > 0 ? `${String(names)} ${names === 1 ? "is a bare name" : "are bare names"}: kept as a note and never blocked. ${EXACT_PATH_NOTE}` : EXACT_PATH_NOTE}
      />
      <ChipList
        title="Always open"
        icon={<SealCheckIcon size={14} />}
        items={preset.allowUrls}
        placeholder="docs.rs, developer.mozilla.org"
        clean={cleanDomain}
        invalid="Only sites like docs.rs were added."
        onChange={(allowUrls) => {
          onChange({ allowUrls });
        }}
        note="Exceptions are kept with the preset. Only the PC itself can open a site the guard is already holding."
      />

      <div className="flex flex-wrap items-center gap-2.5 border-t border-line bg-wash px-5 py-4">
        {canDelete ? (
          <Button
            variant={confirming ? "danger" : "quiet"}
            size="sm"
            icon={<TrashIcon />}
            onClick={() => {
              if (!confirming) {
                setConfirming(true);
                return;
              }
              setConfirming(false);
              onDelete();
            }}
            onBlur={() => {
              setConfirming(false);
            }}
          >
            {confirming ? "Delete for good" : "Delete preset"}
          </Button>
        ) : null}
        <span className="flex-1" />
        {dirty ? (
          <Button variant="quiet" size="sm" onClick={onDiscard}>
            Discard changes
          </Button>
        ) : null}
        <Button variant="light" size="sm" icon={<FloppyDiskIcon />} loading={saving} disabled={!dirty || !ready} onClick={onSave}>
          Save preset
        </Button>
      </div>
    </Panel>
  );
}

/**
 * Blocklists & presets: every preset down the side, and the open one laid out to edit. Each is saved to the
 * server on its own, so a half-made preset never changes the others.
 */
export function PresetsTab({ config, loading, save }: { config: LockdownConfig | null; loading: boolean; save: (patch: Partial<LockdownConfig>) => Promise<LockdownConfig> }) {
  const saved = config?.presets ?? [];
  const [drafts, setDrafts] = useState<Readonly<Record<string, LockdownPresetConfig>>>({});
  const [fresh, setFresh] = useState<readonly LockdownPresetConfig[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const all = [...saved, ...fresh.filter((each) => !saved.some((preset) => preset.id === each.id))];
  const open = all.find((preset) => preset.id === selected) ?? all[0];
  const shown = open ? (drafts[open.id] ?? open) : undefined;
  const isSaved = (id: string) => saved.some((preset) => preset.id === id);
  const isDirty = (id: string) => drafts[id] !== undefined || !isSaved(id);

  const forget = (id: string) => {
    setDrafts((last) => Object.fromEntries(Object.entries(last).filter(([key]) => key !== id)));
    setFresh((last) => last.filter((each) => each.id !== id));
  };

  const persist = (presets: readonly LockdownPresetConfig[], done: string, after: () => void) => {
    setSaving(true);
    save({ presets })
      .then(() => {
        after();
        toast(done);
      })
      .catch(() => {
        toast("Couldn’t reach the server. Nothing was saved.");
      })
      .finally(() => {
        setSaving(false);
      });
  };

  if (loading && !config) {
    return (
      <Panel label="Loading presets">
        <p className="px-5 py-8 text-label text-ink-3">Reading your presets from the server…</p>
      </Panel>
    );
  }
  if (!config) {
    return (
      <Panel label="Presets unavailable">
        <p className="px-5 py-8 text-label text-ink-3">The server didn’t answer, so presets can’t be edited right now. Arming still works with the built-in three.</p>
      </Panel>
    );
  }

  return (
    <div className="grid grid-cols-[17rem_minmax(0,1fr)] items-start gap-7 @max-split/horizon:grid-cols-1">
      <Panel label="Presets">
        <nav aria-label="Presets" className="flex flex-col gap-0.5 p-2">
          {all.map((preset) => {
            const name = (drafts[preset.id] ?? preset).name.trim() || "Untitled preset";
            return (
              <NavItem
                key={preset.id}
                label={name}
                icon={iconFor(drafts[preset.id] ?? preset)}
                current={preset.id === open?.id}
                trailing={isDirty(preset.id) ? <Lamp on /> : durationShort((drafts[preset.id] ?? preset).defaultMinutes)}
                onClick={() => {
                  setSelected(preset.id);
                }}
              />
            );
          })}
        </nav>
        <div className="border-t border-line p-2">
          <Button
            variant="quiet"
            size="sm"
            icon={<PlusIcon />}
            onClick={() => {
              const next = blankPreset();
              setFresh((last) => [...last, next]);
              setSelected(next.id);
            }}
            className="w-full"
          >
            New preset
          </Button>
        </div>
      </Panel>

      {shown && open ? (
        <Editor
          key={open.id}
          preset={shown}
          dirty={isDirty(open.id)}
          saved={isSaved(open.id)}
          saving={saving}
          canDelete={!isSaved(open.id) || saved.length > 1}
          onChange={(patch) => {
            setDrafts((last) => ({ ...last, [open.id]: { ...(last[open.id] ?? shown), ...patch } }));
          }}
          onDiscard={() => {
            forget(open.id);
            if (!isSaved(open.id)) setSelected(null);
          }}
          onSave={() => {
            const next = { ...shown, name: shown.name.trim(), tagline: shown.tagline.trim() };
            const presets = isSaved(open.id) ? saved.map((preset) => (preset.id === open.id ? next : preset)) : [...saved, next];
            persist(presets, `Saved ${next.name}`, () => {
              forget(open.id);
            });
          }}
          onDelete={() => {
            if (!isSaved(open.id)) {
              forget(open.id);
              setSelected(null);
              return;
            }
            persist(
              saved.filter((preset) => preset.id !== open.id),
              `Deleted ${open.name}`,
              () => {
                forget(open.id);
                setSelected(null);
              },
            );
          }}
        />
      ) : null}
    </div>
  );
}
